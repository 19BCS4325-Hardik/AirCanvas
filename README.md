# AirCanvas

<!-- Recorded with a simulated hand by scripts/record-demo.mjs. Replace with a real recording if you have one. -->
![AirCanvas demo: a house and a smiley face drawn in the air turn into emoji](docs/demo.gif)

Draw in the air with your finger. AirCanvas follows your hand through the webcam, lets you draw and control everything with gestures, and recognises what you drew.

**[Live demo](https://19bcs4325-hardik.github.io/AirCanvas/)** · works best in Chrome or Edge on a laptop

Everything runs in your browser. There is no backend and no API key, and your video never leaves your computer.

## Features

- **Air drawing** with smooth strokes, 8 colours and 4 brush sizes
- **Touch-free controls:** rest your fingertip on any button for a second to press it
- **Grab and move:** pinch a doodle to drag it, or use both hands to resize it
- **Doodle recognition:** pause after drawing to see the top 3 guesses out of 28 things. A confident guess turns your doodle into an emoji
- **Presentation mode:** open images or a PDF, swipe to change slides, use your finger as a laser pointer or draw on the slide
- **Save as PNG**, sound effects, and undo that also brings back a cleared drawing

## Gesture cheat sheet

| Gesture | What it does |
| --- | --- |
| ☝️ Index finger up | Draw (laser pointer in presentation mode) |
| ✌️ Index and middle fingers up | Move the cursor without drawing |
| ⏱️ Fingertip on a button for 1 s | Press the button |
| 🤏 Pinch on a doodle | Grab and move it |
| 🤏🤏 Pinch with both hands | Resize it |
| ✊ Fist | Undo |
| 🖐️ Open palm, held still for 1.5 s | Clear |
| 👋 Open palm, swiped left / right | Next / previous slide |

| Key | | Key | |
| --- | --- | --- | --- |
| `D` | Show hand landmarks | `P` | Presentation mode |
| `Z` | Undo | `←` `→` | Change slide |
| `C` | Clear | `L` | Laser / pen |
| `S` | Save PNG | `M` | Mute |
| `H` | Show gestures | | |

**What it can recognise:** airplane, apple, bicycle, butterfly, car, cat, clock, cloud, cup, eyeglasses, fish, flower, heart, hot air balloon, house, ice cream, key, lightning, moon, mushroom, pizza, rainbow, smiley face, snowman, star, sun, tree, umbrella.

## Run it locally

You need Node.js 22 or newer.

```sh
npm install
npm run dev
```

Open the address it prints and allow camera access. Browsers only allow the camera on `localhost` or HTTPS.

```sh
npm test                # gesture and filter logic
npm run test:browser    # full app in Chrome, with simulated hands
npm run build           # production build in dist/
```

## How it works

```
webcam → MediaPipe → smoothing + gesture logic → strokes → 28×28 bitmap → CNN → emoji
```

1. **Hand tracking.** MediaPipe's HandLandmarker finds 21 points on each hand in every camera frame ([tracker.js](src/tracker.js)). If the app drops below 30 FPS, it lowers the detection resolution, then tracks one hand instead of two.
2. **Gesture logic.** [gestures.js](src/gestures.js) checks which fingers are straight and how far apart the thumb and index tips are relative to the size of the hand, so distance from the camera doesn't matter. A gesture counts only after 4 matching frames. A One Euro filter steadies the fingertip without adding lag.
3. **Drawing.** Strokes are stored as lists of points and drawn as quadratic curves ([scene.js](src/scene.js)). Pixels are only a rendering, which keeps undo, moving, scaling and recognition simple.
4. **Recognition.** After a 1.5 s pause, the strokes are redrawn exactly the way Google's Quick, Draw! bitmaps were made ([recognizer.js](src/recognizer.js)). A small CNN (244k parameters, about 1 MB) then classifies them in TensorFlow.js.

**Privacy.** The hand model, WebAssembly files and doodle model are all served by the app itself. MediaPipe tries to send usage metrics to Google, so the page sets a Content Security Policy that blocks connections to any other site ([vite.config.js](vite.config.js)).

## Retrain the doodle model

The trained model is already in `public/model/`. To change the categories or retrain:

```sh
cd training
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python train.py
```

The script downloads the drawings (about 200 MB), trains the CNN, prints the test accuracy, saves `training/confusion_matrix.png` and writes the model to `public/model/`. Options: `--samples`, `--test-samples`, `--epochs`, `--batch`.

To add a category, pick one from the [Quick, Draw! list](https://github.com/googlecreativelab/quickdraw-dataset/blob/master/categories.txt), add it to `CLASSES` in `training/train.py`, and give it an emoji in `EMOJI` in `src/recognizer.js`.

**Results of the included model** (8,000 training and 1,000 test drawings per class): 93.0% test accuracy, and 97.4% with the right answer in the top 3. Moon (86%), key (88%) and mushroom (88%) are the hardest. These figures are for Quick, Draw! drawings made with a mouse or finger; air drawings are wobblier, so expect somewhat lower accuracy.

Quick, Draw! has no "heart" category, so `train.py` generates its own heart drawings. They are left out of the figures above, because scoring 100% on generated data says little about real hearts.

![Confusion matrix](training/confusion_matrix.png)

## Deploy to GitHub Pages

1. Push the project to a GitHub repository with a `main` branch.
2. In the repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` now tests, builds and publishes the site. Put its address in the live demo link above.

## Credits

[MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (Apache 2.0), [TensorFlow.js](https://www.tensorflow.org/js) (Apache 2.0), [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), and the [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset) by Google (CC BY 4.0).
