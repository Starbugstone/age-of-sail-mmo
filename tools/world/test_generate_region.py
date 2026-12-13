"""Rebake the published elevation tiles and check the navigated water and island relief."""

import gzip
import hashlib
import shutil
import tempfile
import unittest
from pathlib import Path

import numpy as np
from generate_region import ROOT, generate, gullies
from scipy import ndimage

REGION = ROOT / "shared/data/world/lab-region"


def decode(payload):
    field = np.zeros((1025, 1025), dtype="<i2")
    for tile in range(256):
        x, z = tile % 16 * 64, tile // 16 * 64
        posts = np.frombuffer(payload, dtype="<i2", count=65 * 65, offset=tile * 65 * 65 * 3)
        field[z : z + 65, x : x + 65] = posts.reshape(65, 65)
    return field


class RegionTest(unittest.TestCase):
    def test_design_alone_recreates_published_region(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            shutil.copyfile(REGION / "design.json", path / "design.json")
            generate(path)
            for name in ("manifest.json", "chart.json", "tiles.bin"):
                actual, published = (path / name).read_bytes(), (REGION / name).read_bytes()
                if name == "tiles.bin":
                    # Ignore gzip header differences across operating systems.
                    actual, published = gzip.decompress(actual), gzip.decompress(published)
                self.assertEqual(
                    hashlib.sha256(actual).digest(), hashlib.sha256(published).digest(), name
                )

    def test_original_seabed_shoreline_cells_and_settlement_foundations(self):
        posts = decode(gzip.decompress((REGION / "tiles.bin").read_bytes()))
        z, x = (np.indices(posts.shape) - 512) * 7.8125
        wet = ndimage.maximum_filter(posts <= 0, 3)
        velastra = np.hypot(x - 125, z - 108) <= 136
        torre = np.hypot(x - 2185, z + 1395) <= 138
        # The pre-ridge survey, in signed decimetres with a sentinel outside the protected areas.
        protected = np.where(wet | velastra | torre, posts, -32768).astype("<i2")
        self.assertEqual(
            hashlib.sha256(protected.tobytes()).hexdigest(),
            "20ac4aa25ec2498287a481c0dd6dcae4f0f3e99ecee2c4e267b66479635b8b94",
        )

    def test_runoff_collects_between_flanks_and_fades_at_the_shore(self):
        z, x = np.indices((81, 81))
        ground = 240 - z * 2 + np.abs(x - 40) * 3
        ground[[0, -1], :] = ground[:, [0, -1]] = 0
        cut = gullies(ground.astype(float))
        self.assertGreater(cut[55, 40], cut[55, 20] + 5)
        np.testing.assert_allclose(cut, cut[:, ::-1], atol=1e-8)
        self.assertTrue(np.all(cut[ground == 0] == 0))

    def test_runoff_cannot_wrap_across_the_map_border(self):
        with self.assertRaisesRegex(ValueError, "open water"):
            gullies(np.ones((5, 5)))


if __name__ == "__main__":
    unittest.main()
