"""Train the AirCanvas doodle classifier and export it for TensorFlow.js.

    python train.py                     # full run
    python train.py --samples 5000 --epochs 5

Only the first N drawings of each category are fetched (HTTP range requests), so
the download is ~8 MB per class instead of ~100 MB.
"""
import argparse
import json
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
OUT = HERE.parent / "public" / "model"
BASE = "https://storage.googleapis.com/quickdraw_dataset/full/numpy_bitmap/"

# Keep in sync with EMOJI in src/recognizer.js (a missing emoji only disables the morph).
CLASSES = [
    "airplane", "apple", "bicycle", "butterfly", "car", "cat", "clock", "cloud",
    "cup", "eyeglasses", "fish", "flower", "hot air balloon", "house", "ice cream",
    "key", "lightning", "moon", "mushroom", "pizza", "rainbow", "smiley face",
    "snowman", "star", "sun", "tree", "umbrella",
]
# Quick, Draw! has no "heart" category, so its samples are generated (see synth_hearts).
SYNTHETIC = ["heart"]


def fetch(name, count):
    """Return (count, 784) uint8 drawings, downloading only the bytes needed."""
    cache = DATA / f"{name}_{count}.npy"
    if cache.exists():
        return np.load(cache)
    url = BASE + urllib.parse.quote(name) + ".npy"
    # .npy header is 80-128 bytes; ask for a little extra and parse it properly.
    req = urllib.request.Request(url, headers={"Range": f"bytes=0-{count * 784 + 255}"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Could not download '{name}': HTTP {e.code}. Is it a Quick, Draw! category?")
    assert raw[:6] == b"\x93NUMPY", f"unexpected file format for {name}"
    if raw[6] == 1:
        start = 10 + int.from_bytes(raw[8:10], "little")
    else:
        start = 12 + int.from_bytes(raw[8:12], "little")
    body = np.frombuffer(raw, np.uint8, offset=start)
    n = min(count, len(body) // 784)
    arr = body[: n * 784].reshape(n, 784).copy()
    DATA.mkdir(exist_ok=True)
    np.save(cache, arr)
    print(f"  {name}: {n}")
    return arr


def synth_hearts(count, seed):
    """Hand-drawn-looking hearts, rasterised like the Quick, Draw! bitmaps."""
    from PIL import Image, ImageDraw

    rng = np.random.default_rng(seed)
    out = np.empty((count, 784), np.uint8)
    S = 8  # supersampling
    for i in range(count):
        # One or two strokes starting at the notch or the tip, often not quite closed.
        start = rng.choice([0, np.pi]) + rng.normal(0, 0.12)
        sweep = 2 * np.pi + rng.normal(0, 0.15)
        t = start + np.linspace(0, sweep, 60) * rng.choice([-1, 1])
        x = np.sign(np.sin(t)) * np.abs(np.sin(t)) ** rng.uniform(1.8, 3.2) * 16
        y = -(13 * np.cos(t) - rng.uniform(3.5, 7) * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
        side = x > 0
        x[side] *= rng.uniform(0.8, 1.2)
        y[side] *= rng.uniform(0.92, 1.08)
        # Low-frequency wobble, so the outline is not a perfect curve.
        for _ in range(3):
            f, a = rng.uniform(0.5, 5), rng.uniform(0, 0.7)
            x += a * np.sin(f * t + rng.uniform(0, 6.3))
            y += a * np.cos(f * t + rng.uniform(0, 6.3))
        x *= rng.uniform(0.75, 1.3)
        r = rng.normal(0, 0.14)
        x, y = x * np.cos(r) - y * np.sin(r), x * np.sin(r) + y * np.cos(r)
        # Quick, Draw! rendering: longest side 255, 16-unit pen, 16-unit padding, centred.
        x, y = x - x.min(), y - y.min()
        k = 255 / max(x.max(), y.max())
        x, y = x * k, y * k
        ox, oy = (256 - x.max()) / 2 + 24, (256 - y.max()) / 2 + 24
        s = 28 * S / 304
        pts = [((a + ox) * s, (b + oy) * s) for a, b in zip(x, y)]
        im = Image.new("L", (28 * S, 28 * S))
        d = ImageDraw.Draw(im)
        w = 16 * s
        d.line(pts, fill=255, width=round(w), joint="curve")
        for px, py in (pts[0], pts[-1]):
            d.ellipse([px - w / 2, py - w / 2, px + w / 2, py + w / 2], fill=255)
        out[i] = np.asarray(im.resize((28, 28), Image.BOX)).reshape(-1)
    return out


def build_model(n):
    from keras import Input, Sequential, layers as L

    return Sequential([
        Input((28, 28, 1)),
        L.Conv2D(32, 3, padding="same", activation="relu"),
        L.MaxPooling2D(),
        L.Conv2D(64, 3, padding="same", activation="relu"),
        L.MaxPooling2D(),
        L.Conv2D(128, 3, padding="same", activation="relu"),
        L.MaxPooling2D(),
        L.Flatten(),
        L.Dropout(0.3),
        L.Dense(128, activation="relu"),
        L.Dropout(0.4),
        L.Dense(n, activation="softmax"),
    ])


def export_tfjs(model, labels, out):
    """Write a TensorFlow.js layers model.

    Done by hand because the `tensorflowjs` pip package pins old dependencies and
    does not install on current Python versions. Supports only the layer types
    used in build_model.
    """
    layers, specs, blob = [], [], b""
    for i, layer in enumerate(model.layers):
        kind = type(layer).__name__
        c = layer.get_config()
        cfg = {"name": layer.name, "trainable": False}
        if kind == "Conv2D":
            cfg |= {k: c[k] for k in ("filters", "kernel_size", "strides", "padding", "activation", "use_bias")}
            cfg["data_format"] = "channels_last"
        elif kind == "MaxPooling2D":
            cfg |= {k: c[k] for k in ("pool_size", "strides", "padding")}
            cfg["data_format"] = "channels_last"
        elif kind == "Dense":
            cfg |= {k: c[k] for k in ("units", "activation", "use_bias")}
        elif kind == "Dropout":
            cfg["rate"] = c["rate"]
        elif kind != "Flatten":
            raise ValueError(f"export_tfjs does not support {kind}")
        if i == 0:
            cfg["batch_input_shape"] = [None, *model.input_shape[1:]]
            cfg["dtype"] = "float32"
        layers.append({"class_name": kind, "config": cfg})
        for name, w in zip(("kernel", "bias"), layer.get_weights()):
            w = w.astype("<f4")
            specs.append({"name": f"{layer.name}/{name}", "shape": list(w.shape), "dtype": "float32"})
            blob += w.tobytes()
    out.mkdir(parents=True, exist_ok=True)
    (out / "weights.bin").write_bytes(blob)
    (out / "model.json").write_text(json.dumps({
        "format": "layers-model",
        "generatedBy": "aircanvas training/train.py",
        "convertedBy": None,
        "modelTopology": {
            "keras_version": "2.15.0",
            "backend": "tensorflow",
            "model_config": {"class_name": "Sequential", "config": {"name": "doodles", "layers": layers}},
        },
        "weightsManifest": [{"paths": ["weights.bin"], "weights": specs}],
    }))
    (out / "labels.json").write_text(json.dumps(labels))


def save_confusion(cm, labels, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    pct = cm / cm.sum(1, keepdims=True) * 100
    fig, ax = plt.subplots(figsize=(13, 12))
    im = ax.imshow(pct, cmap="Blues", vmin=0, vmax=100)
    ax.set_xticks(range(len(labels)), labels, rotation=60, ha="right")
    ax.set_yticks(range(len(labels)), labels)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("Actual")
    ax.set_title("Doodle classifier confusion matrix (% of each actual class)")
    for i, j in np.argwhere(pct >= 1):
        ax.text(j, i, f"{pct[i, j]:.0f}", ha="center", va="center", fontsize=7,
                color="white" if pct[i, j] > 55 else "black")
    fig.colorbar(im, fraction=0.04, label="%")
    fig.tight_layout()
    fig.savefig(path, dpi=110)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", type=int, default=8000, help="training samples per class")
    ap.add_argument("--test-samples", type=int, default=1000, help="held-out samples per class")
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--batch", type=int, default=256)
    args = ap.parse_args()

    import keras
    import tensorflow as tf

    keras.utils.set_random_seed(7)
    labels = CLASSES + SYNTHETIC
    total = args.samples + args.test_samples
    print(f"Fetching {total} drawings for each of {len(CLASSES)} categories")
    with ThreadPoolExecutor(8) as pool:
        sets = list(pool.map(lambda c: fetch(c, total), CLASSES))
    sets.append(synth_hearts(total, seed=1))

    k = args.test_samples
    x_test = np.concatenate([s[:k] for s in sets])
    x_train = np.concatenate([s[k:] for s in sets])
    y_test = np.concatenate([np.full(len(s[:k]), i) for i, s in enumerate(sets)])
    y_train = np.concatenate([np.full(len(s[k:]), i) for i, s in enumerate(sets)])
    x_test = x_test.reshape(-1, 28, 28, 1).astype("float32") / 255
    order = np.random.permutation(len(x_train))
    x_train, y_train = x_train[order].reshape(-1, 28, 28, 1), y_train[order]

    model = build_model(len(labels))
    model.summary()
    # Slight rotation / zoom / shift: air drawings are wobblier than mouse drawings.
    # Lives in the input pipeline, so it is not part of the exported model.
    augment = keras.Sequential([
        keras.layers.RandomRotation(0.04, fill_mode="constant"),
        keras.layers.RandomZoom((-0.05, 0.15), (-0.05, 0.15), fill_mode="constant"),
        keras.layers.RandomTranslation(0.04, 0.04, fill_mode="constant"),
    ])
    train = (
        tf.data.Dataset.from_tensor_slices((x_train, y_train))
        .shuffle(20000)
        .batch(args.batch)
        .map(lambda x, y: (augment(tf.cast(x, tf.float32) / 255, training=True), y),
             num_parallel_calls=tf.data.AUTOTUNE)
        .prefetch(tf.data.AUTOTUNE)
    )
    steps = -(-len(x_train) // args.batch) * args.epochs
    model.compile(
        keras.optimizers.Adam(keras.optimizers.schedules.CosineDecay(1.5e-3, steps)),
        "sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )
    model.fit(train, validation_data=(x_test, y_test), epochs=args.epochs, verbose=2)

    probs = model.predict(x_test, batch_size=1024, verbose=0)
    pred = probs.argmax(1)
    real = y_test < len(CLASSES)
    top3 = (np.argsort(probs, 1)[:, -3:] == y_test[:, None]).any(1)
    cm = np.zeros((len(labels), len(labels)), int)
    np.add.at(cm, (y_test, pred), 1)
    print(f"\nTest accuracy (real Quick, Draw! classes): {(pred == y_test)[real].mean():.2%}")
    print(f"Top-3 accuracy (real classes):             {top3[real].mean():.2%}")
    print(f"Synthetic 'heart' class:                   {(pred == y_test)[~real].mean():.2%} (generated data)")
    for i in np.argsort(np.diag(cm) / cm.sum(1)):
        print(f"  {labels[i]:<16}{cm[i, i] / cm[i].sum():.1%}")

    save_confusion(cm, labels, HERE / "confusion_matrix.png")
    export_tfjs(model, labels, OUT)
    # A few reference predictions let the JS tests confirm the export is faithful.
    idx = np.arange(0, len(x_test), len(x_test) // 56)
    (HERE / "reference.json").write_text(json.dumps({
        "x": (x_test[idx].reshape(len(idx), -1) * 255).round().astype(int).tolist(),
        "y": y_test[idx].tolist(),
        "probs": probs[idx].round(6).tolist(),
    }))
    print(f"\nExported to {OUT}")


if __name__ == "__main__":
    main()
