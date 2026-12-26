import 'dart:async';
import 'dart:io';

import 'package:camera/camera.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/permissions/technician_permissions.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';

import 'papers_parts.dart';

/// The app's own camera for papers: dark, a green frame to fill, one large
/// button. The same page for every paper, only the words change.
class PaperCamera extends StatefulWidget {
  const PaperCamera({
    super.key,
    required this.title,
    required this.hint,
    required this.onClose,
    required this.onPhoto,
    this.tall = true,
    this.saved = '',
    this.onNoPaper,
  });

  final String title;

  /// "Whole page inside the frame".
  final String hint;
  final VoidCallback onClose;

  /// The photo's file. The picture stays still on screen until this ends.
  final Future<void> Function(String path) onPhoto;

  /// A full page; a receipt or a slip has a smaller frame.
  final bool tall;

  /// "Job card 4821 saved".
  final String saved;

  /// "I don't have this paper"; null hides it.
  final VoidCallback? onNoPaper;

  /// Tests and the screen-picture tool: what stands in for the camera.
  @visibleForTesting
  static Widget Function(BuildContext context, String title)? debugPreview;
  @visibleForTesting
  static Future<String?> Function(String title)? debugShoot;

  @override
  State<PaperCamera> createState() => _PaperCameraState();
}

class _PaperCameraState extends State<PaperCamera>
    with WidgetsBindingObserver {
  CameraController? _camera;
  bool _opening = false;
  bool _refused = false;
  bool _broken = false;
  bool _light = false;

  /// The photo just taken, shown while it is being kept and read.
  String? _frozen;
  bool _busy = false;

  bool get _fake => PaperCamera.debugPreview != null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_open());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_camera?.dispose());
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (_fake) return;
    // Another app may need the camera while this one is behind it.
    if (state == AppLifecycleState.paused) {
      final camera = _camera;
      _camera = null;
      _light = false;
      if (mounted) setState(() {});
      unawaited(camera?.dispose());
    } else if (state == AppLifecycleState.resumed && _camera == null) {
      unawaited(_open());
    }
  }

  Future<void> _open() async {
    if (_fake || _opening) return;
    _opening = true;
    CameraController? camera;
    try {
      final all = await availableCameras();
      if (all.isEmpty) throw CameraException('none', 'No camera');
      final back = all.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => all.first,
      );
      camera = CameraController(
        back,
        ResolutionPreset.veryHigh,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.jpeg,
      );
      await camera.initialize();
      await camera.lockCaptureOrientation(DeviceOrientation.portraitUp);
      try {
        await camera.setFlashMode(FlashMode.off);
      } catch (_) {}
      if (!mounted) {
        await camera.dispose();
        return;
      }
      setState(() {
        _camera = camera;
        _refused = false;
        _broken = false;
      });
    } on CameraException catch (e) {
      unawaited(camera?.dispose());
      if (!mounted) return;
      setState(() {
        _refused = e.code.contains('AccessDenied') ||
            e.code.contains('AccessRestricted') ||
            e.code.toLowerCase().contains('permission');
        _broken = !_refused;
      });
    } catch (_) {
      if (mounted) setState(() => _broken = true);
    } finally {
      _opening = false;
    }
  }

  Future<void> _use(String path) async {
    if (!mounted) return;
    setState(() {
      _busy = true;
      _frozen = path;
    });
    try {
      await widget.onPhoto(path);
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _frozen = null;
        });
      }
    }
  }

  Future<void> _shoot() async {
    if (_busy) return;
    if (_fake) {
      final path = await PaperCamera.debugShoot?.call(widget.title);
      if (path != null) await _use(path);
      return;
    }
    final camera = _camera;
    if (camera == null || !camera.value.isInitialized) {
      await _open();
      return;
    }
    setState(() => _busy = true);
    unawaited(HapticFeedback.mediumImpact());
    try {
      final file = await camera.takePicture();
      if (_light) {
        _light = false;
        try {
          await camera.setFlashMode(FlashMode.off);
        } catch (_) {}
      }
      await _use(file.path);
      unawaited(_forget(file.path));
    } catch (_) {
      if (!mounted) return;
      setState(() => _busy = false);
      AppSnackBars.errorSnackBar(
          t('The photo did not work. Please take it again.'));
    }
  }

  /// The large original is not needed once the app keeps its own copy.
  Future<void> _forget(String path) async {
    try {
      await File(path).delete();
    } catch (_) {}
  }

  Future<void> _gallery() async {
    if (_busy) return;
    try {
      final file = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 2400,
        maxHeight: 2400,
        imageQuality: 90,
        requestFullMetadata: false,
      );
      if (file != null) await _use(file.path);
    } catch (_) {
      AppSnackBars.errorSnackBar(t('Could not open the camera or gallery.'));
    }
  }

  Future<void> _switchLight() async {
    final camera = _camera;
    if (camera == null) return;
    try {
      await camera.setFlashMode(_light ? FlashMode.off : FlashMode.torch);
      if (mounted) setState(() => _light = !_light);
    } catch (_) {}
  }

  Widget _picture(BuildContext context) {
    final frozen = _frozen;
    if (frozen != null) {
      return Image.file(File(frozen),
          fit: BoxFit.cover, width: double.infinity, height: double.infinity);
    }
    if (_fake) return PaperCamera.debugPreview!(context, widget.title);
    final camera = _camera;
    if (camera != null && camera.value.isInitialized) {
      final size = camera.value.previewSize;
      return ClipRect(
        child: SizedBox.expand(
          child: FittedBox(
            fit: BoxFit.cover,
            child: SizedBox(
              // The sensor lies on its side.
              width: size?.height ?? 1080,
              height: size?.width ?? 1920,
              child: CameraPreview(camera),
            ),
          ),
        ),
      );
    }
    if (_refused || _broken) {
      return Center(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 36.w),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.no_photography_outlined,
                  color: Colors.white70, size: 40.r),
              SizedBox(height: 14.h),
              Text(
                _refused
                    ? t('The app may not use the camera yet.')
                    : t('The camera did not open.'),
                textAlign: TextAlign.center,
                style: papersText(16, Colors.white,
                    weight: FontWeight.w600, height: 1.4),
              ),
              SizedBox(height: 16.h),
              PlainButton(
                _refused ? t('Open settings') : t('Try again'),
                onPressed: () => _refused
                    ? unawaited(TechnicianPermissions.openAppSettings())
                    : unawaited(_open()),
              ),
            ],
          ),
        ),
      );
    }
    return const Center(
      child: CircularProgressIndicator(color: Colors.white54),
    );
  }

  @override
  Widget build(BuildContext context) {
    final showFrame = !_refused && !_broken;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: const Color(0xFF0E0F11),
        body: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 10.h),
                child: Row(
                  children: [
                    _RoundButton(
                      icon: Icons.close_rounded,
                      label: t('Close'),
                      onTap: _busy ? null : widget.onClose,
                    ),
                    Expanded(
                      child: Text(
                        widget.title,
                        textAlign: TextAlign.center,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: papersText(16, Colors.white,
                            weight: FontWeight.w700),
                      ),
                    ),
                    _RoundButton(
                      icon: _light
                          ? Icons.flash_on_rounded
                          : Icons.flash_off_rounded,
                      label: t('Light'),
                      on: _light,
                      onTap: _busy ? null : () => unawaited(_switchLight()),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    ColoredBox(
                      color: const Color(0xFF1D1F22),
                      child: _picture(context),
                    ),
                    if (showFrame && _frozen == null)
                      Padding(
                        padding: EdgeInsets.fromLTRB(
                          widget.tall ? 20.w : 38.w,
                          widget.tall ? 20.h : 52.h,
                          widget.tall ? 20.w : 38.w,
                          // Room for the hint under the frame.
                          52.h,
                        ),
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(12.r),
                            border: Border.all(
                                color: const Color(0xFF32D583), width: 3),
                          ),
                        ),
                      ),
                    Align(
                      alignment: Alignment.bottomCenter,
                      child: Padding(
                        padding: EdgeInsets.only(bottom: 10.h),
                        child: _busy
                            ? _Hint(t('One moment…'), spinner: true)
                            : showFrame
                                ? _Hint(widget.hint)
                                : const SizedBox.shrink(),
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: 26.h),
              Padding(
                padding: EdgeInsets.symmetric(horizontal: 14.w),
                child: Row(
                  children: [
                    Expanded(
                      child: widget.saved.isEmpty
                          ? const SizedBox.shrink()
                          : Row(
                              children: [
                                Icon(Icons.check_rounded,
                                    size: 18.r,
                                    color: const Color(0xFF32D583)),
                                SizedBox(width: 6.w),
                                Expanded(
                                  child: Text(
                                    widget.saved,
                                    style: papersText(
                                        12.5, const Color(0xFF32D583),
                                        weight: FontWeight.w600, height: 1.35),
                                  ),
                                ),
                                SizedBox(width: 10.w),
                              ],
                            ),
                    ),
                    _Shutter(onTap: _busy ? null : () => unawaited(_shoot())),
                    Expanded(
                      child: Align(
                        alignment: AlignmentDirectional.centerEnd,
                        child: TextButton(
                          onPressed: _busy ? null : () => unawaited(_gallery()),
                          style: TextButton.styleFrom(
                            foregroundColor: Colors.white,
                            minimumSize: Size(0, 48.h),
                            padding: EdgeInsets.symmetric(horizontal: 4.w),
                          ),
                          child: SizedBox(
                            width: 92.w,
                            child: Text(
                              t('Choose from the gallery'),
                              textAlign: TextAlign.end,
                              style: papersText(12.5, const Color(0xFFD0D5DD),
                                  height: 1.35),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: 18.h),
              SizedBox(
                height: 50.h,
                child: widget.onNoPaper == null
                    ? null
                    : UnderlinedLink(
                        t('I don’t have this paper'),
                        color: Colors.white,
                        onTap: _busy ? null : widget.onNoPaper,
                      ),
              ),
              SizedBox(height: 12.h),
            ],
          ),
        ),
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton(
      {required this.icon,
      required this.label,
      required this.onTap,
      this.on = false});

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool on;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: label,
      child: Material(
        color: on ? const Color(0xFFFEC84B) : const Color(0xFF2B2E33),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: SizedBox(
            width: 44.r,
            height: 44.r,
            child: Icon(icon,
                size: 22.r, color: on ? SanadColors.ink : Colors.white),
          ),
        ),
      ),
    );
  }
}

class _Hint extends StatelessWidget {
  const _Hint(this.text, {this.spinner = false});

  final String text;
  final bool spinner;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 8.h),
      decoration: BoxDecoration(
        color: const Color(0xE6111214),
        borderRadius: BorderRadius.circular(SanadRadius.round),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (spinner) ...[
            SizedBox(
              width: 14.r,
              height: 14.r,
              child: const CircularProgressIndicator(
                  strokeWidth: 2, color: Colors.white),
            ),
            SizedBox(width: 9.w),
          ],
          Text(text,
              style: papersText(13, Colors.white, weight: FontWeight.w600)),
        ],
      ),
    );
  }
}

class _Shutter extends StatelessWidget {
  const _Shutter({required this.onTap});

  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: t('Take the photo'),
      child: GestureDetector(
        key: const ValueKey('paper-shutter'),
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Container(
          width: 82.r,
          height: 82.r,
          padding: EdgeInsets.all(5.r),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 4),
          ),
          child: DecoratedBox(
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: onTap == null ? Colors.white54 : Colors.white,
            ),
          ),
        ),
      ),
    );
  }
}
