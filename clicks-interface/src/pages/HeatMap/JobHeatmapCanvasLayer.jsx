import { useEffect, useRef } from "react";
import { useGoogleMap } from "@react-google-maps/api";
import { attachHeatmapWebGLOverlay } from "./heatmapWebGLOverlay";

/**
 * The heat layer and the job dots on the map. `gridSize` is the size, in
 * degrees, of the squares the server grouped the jobs into for this view.
 */
function JobHeatmapCanvasLayer({ heatPoints, dotPoints, gridSize }) {
  const map = useGoogleMap();
  const overlayRef = useRef(null);

  useEffect(() => {
    if (!map || !window.google?.maps) return undefined;

    overlayRef.current = attachHeatmapWebGLOverlay(map, {
      heat: heatPoints,
      dots: dotPoints,
      gridDeg: gridSize,
    });

    return () => {
      overlayRef.current?.setMap(null);
      overlayRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    overlayRef.current?.setHeatPoints(heatPoints, gridSize);
  }, [heatPoints, gridSize]);

  useEffect(() => {
    overlayRef.current?.setDotPoints(dotPoints);
  }, [dotPoints]);

  return null;
}

export default JobHeatmapCanvasLayer;
