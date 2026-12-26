const MESSAGES = {
  NotAllowedError: 'Camera access was blocked. Click the camera icon in the address bar, choose “Allow”, then try again. On macOS, also check System Settings → Privacy & Security → Camera.',
  NotFoundError: 'No camera was found. Connect a webcam and try again.',
  NotReadableError: 'The camera is being used by another app. Close it (Zoom, FaceTime, Photo Booth…) and try again.',
};

/** Starts the webcam on `video`. Rejects with an Error whose message can be shown to the user. */
export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This page can’t use the camera. Open it over HTTPS or on localhost, in a recent browser.');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60, min: 24 } },
    }).catch((e) => {
      if (e.name !== 'OverconstrainedError') throw e;
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    });
    video.srcObject = stream;
    await video.play();
    return stream;
  } catch (e) {
    throw new Error(MESSAGES[e.name] ?? `The camera could not be started (${e.name}: ${e.message}).`);
  }
}
