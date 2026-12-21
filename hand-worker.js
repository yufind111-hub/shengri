// Classic worker for the CJS build. Only coordinates leave this worker.
self.exports = {};
let detector;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      importScripts('vendor/vision_bundle.js');
      const files = await exports.FilesetResolver.forVisionTasks(
        new URL('./vendor/wasm', location.href).href,
      );
      detector = await exports.HandLandmarker.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: new URL('./vendor/hand_landmarker.task', location.href).href,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      postMessage({ ready: true });
    } else {
      const result = detector.detectForVideo(data.frame, data.timestamp);
      postMessage({ points: result.landmarks[0] || null });
    }
  } catch (e) {
    postMessage({ error: String(e) });
  } finally {
    data.frame?.close();
  }
};
