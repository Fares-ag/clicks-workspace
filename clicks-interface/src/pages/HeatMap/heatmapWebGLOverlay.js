/**
 * The heat layer drawn over the Google map, plus the job dots.
 *
 * Two passes. First every group of jobs is added into an off-screen
 * "intensity" picture as a soft bell, weighted by its number of jobs. Then
 * that picture is coloured through the heat ramp. The intensity is divided by
 * the strongest spot in the loaded data, so the busiest place is at the top
 * of the scale at every zoom level.
 *
 * The layer is never hidden while the map moves: it is redrawn whenever the
 * map tells us its projection changed, and it is wider than the screen so a
 * drag does not uncover an empty edge.
 */
import {
  estimateHeatPeak,
  heatKernelRadiusPx,
  heatRampPixels,
  HEAT_FALLOFF,
} from "./heatScale.js";

const INTENSITY_VS = `
  attribute vec2 a_position;
  attribute float a_weight;
  uniform vec2 u_resolution;
  uniform float u_diameter;
  varying float v_weight;
  void main() {
    vec2 clip = (a_position / u_resolution) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    v_weight = max(a_weight, 0.0);
    gl_PointSize = u_diameter;
  }
`;

const INTENSITY_FS = `
  precision mediump float;
  varying float v_weight;
  uniform float u_gain;
  void main() {
    // 0 at the centre of the bell, 1 at its edge
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float strength = v_weight * exp(-d * d * ${HEAT_FALLOFF.toFixed(1)}) * u_gain;
    gl_FragColor = vec4(strength, 0.0, 0.0, 1.0);
  }
`;

const COLOR_VS = `
  attribute vec2 a_corner;
  varying vec2 v_uv;
  void main() {
    v_uv = a_corner * 0.5 + 0.5;
    gl_Position = vec4(a_corner, 0.0, 1.0);
  }
`;

const COLOR_FS = `
  precision mediump float;
  varying vec2 v_uv;
  uniform sampler2D u_intensity;
  uniform sampler2D u_ramp;
  void main() {
    float raw = clamp(texture2D(u_intensity, v_uv).r, 0.0, 1.0);
    // Lift the low end: a quiet suburb should still read against the map.
    float t = pow(raw, 0.6);
    if (t < 0.012) discard;
    gl_FragColor = texture2D(u_ramp, vec2(t, 0.5));
  }
`;

const DOT_VS = `
  attribute vec2 a_position;
  uniform vec2 u_resolution;
  uniform float u_size;
  void main() {
    vec2 clip = (a_position / u_resolution) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = u_size;
  }
`;

const DOT_FS = `
  precision mediump float;
  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float core = 1.0 - smoothstep(0.26, 0.34, dist);
    float edge = 1.0 - smoothstep(0.44, 0.5, dist);
    vec3 fill = vec3(0.35, 0.06, 0.06);
    vec3 color = mix(vec3(1.0), fill, core);
    float alpha = edge * 0.95;
    gl_FragColor = vec4(color * alpha, alpha);
  }
`;

/** The intensity picture is drawn at half size: heat has no fine detail. */
const HEAT_SCALE = 0.5;
/** How much wider than the screen the layer is, per side. */
const MARGIN = 0.3;
const MAX_PIXEL_RATIO = 2;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(msg || "Shader compile failed");
  }
  return shader;
}

function linkProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "Program link failed");
  }
  return program;
}

function dotSizeForZoom(zoom) {
  if (zoom >= 16) return 9;
  if (zoom >= 15) return 7.5;
  if (zoom >= 14) return 6.5;
  return 5.5;
}

/**
 * @param {google.maps.Map} map
 * @param {{ heat?: { lat: number, lng: number, weight?: number }[],
 *           dots?: { lat: number, lng: number }[], gridDeg?: number }} data
 */
export function createHeatmapWebGLOverlay(map, data = {}) {
  const canvas = document.createElement("canvas");
  canvas.style.position = "absolute";
  canvas.style.pointerEvents = "none";

  let gl = null;
  let intensityProgram = null;
  let colorProgram = null;
  let dotProgram = null;
  let heatBuffer = null;
  let dotBuffer = null;
  let quadBuffer = null;
  let rampTexture = null;
  let intensityTarget = null;
  /** How the intensity picture stores numbers: fine steps, or 256 levels. */
  let intensityFormat = null;
  let maxPointSize = 64;

  let iPos = -1;
  let iWeight = -1;
  let iResolution = null;
  let iDiameter = null;
  let iGain = null;
  let cCorner = -1;
  let cIntensity = null;
  let cRamp = null;
  let dPos = -1;
  let dResolution = null;
  let dSize = null;

  let heatPoints = data.heat || [];
  let dotPoints = data.dots || [];
  let gridDeg = data.gridDeg || 0.004;
  let heatProjected = new Float32Array(0);
  let dotProjected = new Float32Array(0);
  let heatCount = 0;
  let dotCount = 0;
  let rafId = null;
  let listeners = [];
  /** True between a zoom starting and the map settling. */
  let zooming = false;
  /** The peak is worked out once per data set, zoom level and spread. */
  let peak = 1;
  let peakKey = "";
  let dataVersion = 0;

  const overlay = new window.google.maps.OverlayView();

  function pickIntensityFormat() {
    const GL2 = window.WebGL2RenderingContext;
    if (GL2 && gl instanceof GL2) {
      if (gl.getExtension("EXT_color_buffer_float")) {
        return { internal: gl.RGBA16F, type: gl.HALF_FLOAT, fine: true };
      }
    } else {
      const half = gl.getExtension("OES_texture_half_float");
      if (
        half &&
        gl.getExtension("OES_texture_half_float_linear") &&
        gl.getExtension("EXT_color_buffer_half_float")
      ) {
        return { internal: gl.RGBA, type: half.HALF_FLOAT_OES, fine: true };
      }
    }
    return { internal: gl.RGBA, type: gl.UNSIGNED_BYTE, fine: false };
  }

  function buildIntensityTarget(iw, ih, format) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, format.internal, iw, ih, 0, gl.RGBA, format.type, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      return null;
    }
    return { fbo, texture, iw, ih };
  }

  function ensureIntensityTarget(iw, ih) {
    if (intensityTarget?.iw === iw && intensityTarget?.ih === ih) return;
    if (intensityTarget) {
      gl.deleteFramebuffer(intensityTarget.fbo);
      gl.deleteTexture(intensityTarget.texture);
    }
    intensityTarget = buildIntensityTarget(iw, ih, intensityFormat);
    if (!intensityTarget && intensityFormat.fine) {
      // This graphics card will not draw into the fine format after all.
      intensityFormat = { internal: gl.RGBA, type: gl.UNSIGNED_BYTE, fine: false };
      intensityTarget = buildIntensityTarget(iw, ih, intensityFormat);
    }
  }

  function initGl() {
    if (gl) return true;
    const options = {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    };
    gl = canvas.getContext("webgl2", options) || canvas.getContext("webgl", options);
    if (!gl) return false;

    intensityFormat = pickIntensityFormat();
    maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] || 64;

    intensityProgram = linkProgram(gl, INTENSITY_VS, INTENSITY_FS);
    colorProgram = linkProgram(gl, COLOR_VS, COLOR_FS);
    dotProgram = linkProgram(gl, DOT_VS, DOT_FS);

    iPos = gl.getAttribLocation(intensityProgram, "a_position");
    iWeight = gl.getAttribLocation(intensityProgram, "a_weight");
    iResolution = gl.getUniformLocation(intensityProgram, "u_resolution");
    iDiameter = gl.getUniformLocation(intensityProgram, "u_diameter");
    iGain = gl.getUniformLocation(intensityProgram, "u_gain");

    cCorner = gl.getAttribLocation(colorProgram, "a_corner");
    cIntensity = gl.getUniformLocation(colorProgram, "u_intensity");
    cRamp = gl.getUniformLocation(colorProgram, "u_ramp");

    dPos = gl.getAttribLocation(dotProgram, "a_position");
    dResolution = gl.getUniformLocation(dotProgram, "u_resolution");
    dSize = gl.getUniformLocation(dotProgram, "u_size");

    heatBuffer = gl.createBuffer();
    dotBuffer = gl.createBuffer();
    quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    rampTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, rampTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, heatRampPixels());

    return true;
  }

  /** Places the canvas over the visible map plus a margin on every side. */
  function updateLayout() {
    const projection = overlay.getProjection();
    const bounds = map.getBounds();
    if (!projection || !bounds) return null;

    const ne = bounds.getNorthEast();
    const sw = bounds.getSouthWest();
    const nw = projection.fromLatLngToDivPixel(new window.google.maps.LatLng(ne.lat(), sw.lng()));
    const se = projection.fromLatLngToDivPixel(new window.google.maps.LatLng(sw.lat(), ne.lng()));
    if (!nw || !se) return null;

    const viewW = Math.max(1, Math.round(se.x - nw.x));
    const viewH = Math.max(1, Math.round(se.y - nw.y));
    const padX = Math.round(viewW * MARGIN);
    const padY = Math.round(viewH * MARGIN);
    const left = Math.round(nw.x) - padX;
    const top = Math.round(nw.y) - padY;
    const width = viewW + padX * 2;
    const height = viewH + padY * 2;

    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const pw = Math.round(width * ratio);
    const ph = Math.round(height * ratio);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    return { projection, left, top, width, height, pw, ph, ratio };
  }

  /** Points in pixels of a `scale`-times picture of the layer; returns how many. */
  function project(points, layout, scale, out, stride) {
    const { projection, left, top } = layout;
    let count = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const pixel = projection.fromLatLngToDivPixel(new window.google.maps.LatLng(p.lat, p.lng));
      if (!pixel) continue;
      const o = count * stride;
      out[o] = (pixel.x - left) * scale;
      out[o + 1] = (pixel.y - top) * scale;
      if (stride === 3) out[o + 2] = p.weight ?? 1;
      count += 1;
    }
    return count;
  }

  function grown(buffer, needed) {
    return buffer.length >= needed
      ? buffer
      : new Float32Array(Math.max(needed, buffer.length * 2 || 4096));
  }

  function drawHeat(layout, zoom) {
    const radius = heatKernelRadiusPx(gridDeg, zoom);
    // Keep each bell within the largest point this graphics card can draw.
    const scale = Math.min(HEAT_SCALE, maxPointSize / (radius * 2));
    const iw = Math.max(1, Math.round(layout.width * scale));
    const ih = Math.max(1, Math.round(layout.height * scale));

    heatProjected = grown(heatProjected, heatPoints.length * 3);
    heatCount = project(heatPoints, layout, scale, heatProjected, 3);
    if (heatCount === 0) return;

    const key = `${dataVersion}|${zoom}|${radius.toFixed(1)}`;
    if (key !== peakKey) {
      peak = estimateHeatPeak(heatPoints, zoom, radius);
      peakKey = key;
    }

    ensureIntensityTarget(iw, ih);
    if (!intensityTarget) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, intensityTarget.fbo);
    gl.viewport(0, 0, iw, ih);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(intensityProgram);
    gl.uniform2f(iResolution, iw, ih);
    gl.uniform1f(iDiameter, radius * 2 * scale);
    gl.uniform1f(iGain, 1 / peak);

    gl.bindBuffer(gl.ARRAY_BUFFER, heatBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, heatProjected.subarray(0, heatCount * 3), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(iPos);
    gl.vertexAttribPointer(iPos, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(iWeight);
    gl.vertexAttribPointer(iWeight, 1, gl.FLOAT, false, 12, 8);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, heatCount);
    gl.disableVertexAttribArray(iWeight);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, layout.pw, layout.ph);

    gl.useProgram(colorProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, intensityTarget.texture);
    gl.uniform1i(cIntensity, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, rampTexture);
    gl.uniform1i(cRamp, 1);
    gl.activeTexture(gl.TEXTURE0);

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(cCorner);
    gl.vertexAttribPointer(cCorner, 2, gl.FLOAT, false, 0, 0);
    // The canvas was just cleared: the colours go straight in.
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function drawDots(layout, zoom) {
    dotProjected = grown(dotProjected, dotPoints.length * 2);
    dotCount = project(dotPoints, layout, layout.ratio, dotProjected, 2);
    if (dotCount === 0) return;

    gl.useProgram(dotProgram);
    gl.uniform2f(dResolution, layout.pw, layout.ph);
    gl.uniform1f(dSize, dotSizeForZoom(zoom) * layout.ratio);

    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, dotProjected.subarray(0, dotCount * 2), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(dPos);
    gl.vertexAttribPointer(dPos, 2, gl.FLOAT, false, 0, 0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, dotCount);
  }

  function render() {
    rafId = null;
    const layout = updateLayout();
    if (!layout || !initGl()) return;

    const zoom = map.getZoom() ?? 11;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, layout.pw, layout.ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    heatCount = 0;
    dotCount = 0;
    if (heatPoints.length > 0) drawHeat(layout, zoom);
    if (dotPoints.length > 0) drawDots(layout, zoom);
  }

  function scheduleRender() {
    if (rafId != null) return;
    rafId = requestAnimationFrame(render);
  }

  overlay.onAdd = function onAdd() {
    overlay.getPanes()?.overlayLayer?.appendChild(canvas);
    listeners = [
      map.addListener("zoom_changed", () => {
        zooming = true;
      }),
      // A drag moves the layer with the map; redrawing keeps its edges filled.
      // During a zoom the map scales the layer itself and calls draw() when
      // the new positions are ready, so nothing is redrawn from here.
      map.addListener("bounds_changed", () => {
        if (!zooming) scheduleRender();
      }),
      map.addListener("idle", () => {
        zooming = false;
        scheduleRender();
      }),
    ];
    scheduleRender();
  };

  // Called by the map whenever positions on it have changed (zoom, resize).
  overlay.draw = function draw() {
    scheduleRender();
  };

  overlay.onRemove = function onRemove() {
    if (rafId != null) cancelAnimationFrame(rafId);
    rafId = null;
    listeners.forEach((l) => l.remove());
    listeners = [];
    canvas.parentNode?.removeChild(canvas);
    if (gl) {
      if (heatBuffer) gl.deleteBuffer(heatBuffer);
      if (dotBuffer) gl.deleteBuffer(dotBuffer);
      if (quadBuffer) gl.deleteBuffer(quadBuffer);
      if (rampTexture) gl.deleteTexture(rampTexture);
      if (intensityTarget) {
        gl.deleteFramebuffer(intensityTarget.fbo);
        gl.deleteTexture(intensityTarget.texture);
      }
      if (intensityProgram) gl.deleteProgram(intensityProgram);
      if (colorProgram) gl.deleteProgram(colorProgram);
      if (dotProgram) gl.deleteProgram(dotProgram);
    }
    gl = null;
    intensityTarget = null;
  };

  /** New heat data, and the size of the squares the server grouped it into. */
  overlay.setHeatPoints = function setHeatPoints(next, nextGridDeg) {
    heatPoints = next || [];
    if (nextGridDeg) gridDeg = nextGridDeg;
    dataVersion += 1;
    scheduleRender();
  };

  overlay.setDotPoints = function setDotPoints(next) {
    dotPoints = next || [];
    scheduleRender();
  };

  /** For tests: what the layer last drew with. */
  overlay.debugState = () => ({
    peak,
    gridDeg,
    heatCount,
    dotCount,
    fine: intensityFormat?.fine ?? null,
    canvas,
  });

  return overlay;
}

export function attachHeatmapWebGLOverlay(map, data) {
  const overlay = createHeatmapWebGLOverlay(map, data);
  overlay.setMap(map);
  return overlay;
}
