"""Fit cyclic pose curves to CMU subject 35. Offline only, see docs/provenance/velastra.md."""

import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from scipy.spatial.transform import Rotation

# Only these two 120 Hz takes, with a zero rest orientation and XYZ axes.
source = {
    "35.asf": "2a8e2eda3c0d7d828566b2a9a8ab36b2b8b3864110574e8b73c8f069fded416c",
    "35_01.amc": "0743f4ea48e7e199cd56b2810b5ce81f8ede08d32ff79aa4e363c44cc4fe33aa",
    "35_17.amc": "8096cd53878242dbc35e987288cef6ae81d4e1c0e207086639bbed5cc06c8fee",
}
metres = 0.0254 / 0.45


def read(name):
    data = (Path(sys.argv[1]) / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != source[name]:
        raise ValueError(f"Unexpected CMU data in {name}")
    return data.decode("ascii")


def skeleton():
    body, hierarchy = read("35.asf").split(":bonedata")[1].split(":hierarchy")
    parents = {}
    for line in hierarchy.splitlines():
        if line.strip():
            parent, *children = line.split()
            parents.update(dict.fromkeys(children, parent))
    for block in body.split("begin")[1:]:
        data = {line.split()[0]: line.split()[1:] for line in block.splitlines() if line.strip()}
        name = data["name"][0]
        axes = Rotation.from_euler("xyz", data["axis"][:3], degrees=True)
        end = np.array(data["direction"], dtype=float) * float(data["length"][0]) * metres
        channels = ["xyz".index(key[-1]) for key in data.get("dof", [])]
        yield name, parents[name], axes, end, channels


def solve(take):
    frames = []
    for line in read(take).splitlines():
        if line.isnumeric():
            frames.append({})
        elif line and not line.startswith(("#", ":")):
            name, *values = line.split()
            frames[-1][name] = np.array(values, dtype=float)

    # Acclaim Euler channels act in each bone's own coordinate system. Accumulate
    # rotations and endpoints in a common frame with travel along positive Z.
    root = np.array([frame["root"] for frame in frames])
    origin = root[:, :3] * metres
    dx, _, dz = origin[-1] - origin[0]
    heading = Rotation.from_euler("y", -np.arctan2(dx, dz))
    rotations = {"root": heading * Rotation.from_euler("xyz", root[:, 3:], degrees=True)}
    points = {"root": heading.apply(origin)}
    for name, parent, axes, end, channels in skeleton():
        rotation = rotations[parent]
        if channels:
            angles = np.zeros((len(frames), 3))
            angles[:, channels] = [frame[name] for frame in frames]
            rotation = rotation * axes * Rotation.from_euler("xyz", angles, degrees=True) * axes.inv()
        rotations[name] = rotation
        points[name] = points[parent] + rotation.apply(end)
    return points, rotations


def midstance(points):
    # The positive-X ankle passing under the pelvis in support defines phase 0.
    # Fit the period to both feet, including partial cycles at the recording ends.
    frames, cycles = [], []
    for side, offset in (("l", 0), ("r", 0.5)):
        z = (points[side + "tibia"] - points["root"])[:, 2]
        crossings = np.where((z[1:] < 0) & (z[:-1] >= 0))[0]
        for n, i in enumerate(crossings):
            frames.append(i + z[i] / (z[i] - z[i + 1]))
            cycles.append(n + offset)
    period, start = np.polyfit(cycles, frames, 1)
    return (np.arange(len(z)) - start) / period


def harmonics(phase):
    wave = 2 * np.pi * phase[:, None] * np.arange(1, 5)
    return np.column_stack((np.ones(len(phase)), np.sin(wave), np.cos(wave)))


def measure(take):
    points, rotations = solve(take)
    phase = midstance(points)
    tracks = {}

    def record(label, signal, times=phase):
        # Remove the performer's static posture and filter marker jitter. Store one
        # smooth period in millimetres or milliradians, with no duplicate last key.
        fit = np.linalg.lstsq(harmonics(times), signal, rcond=None)[0]
        fit[0] = 0
        values = harmonics(np.arange(16) / 16) @ fit
        tracks[label] = np.rint(values * 1000).astype(int).tolist()

    x, y, _ = points["root"].T
    record("shift", x - np.polyval(np.polyfit(phase, x, 1), phase))
    record("rise", y)
    for name, part in (("pelvis", "root"), ("waist", "lowerback"), ("chest", "thorax"), ("head", "head")):
        yaw, pitch, roll = rotations[part].as_euler("YXZ").T
        record(name + "Yaw", yaw)
        record(name + "Roll", roll)
        record(name + "Pitch", pitch)

    # The two arms share an action, sampled half a stride apart on the new rig.
    swings, bends = [], []
    for side in "lr":
        upper = rotations["thorax"].inv().apply(points[side + "humerus"] - points[side + "clavicle"])
        lower = rotations["thorax"].inv().apply(points[side + "radius"] - points[side + "humerus"])
        swings.append(np.arctan2(-upper[:, 2], -upper[:, 1]))
        cosine = np.sum(upper * lower, axis=1) / (np.linalg.norm(upper, axis=1) * np.linalg.norm(lower, axis=1))
        bends.append(np.arccos(np.clip(cosine, -1, 1)))
    both = np.concatenate((phase, phase + 0.5))
    record("swing", np.concatenate(swings), both)
    record("elbow", np.concatenate(bends), both)
    return tracks


if __name__ == "__main__":
    curves = {"walk": measure("35_01.amc"), "run": measure("35_17.amc")}
    print(json.dumps(curves, indent=2))
