"""Pack the NOAA ETOPO1 land elevations used for the rolling sailing mesh."""

import gzip
import hashlib
import sys
from pathlib import Path

import numpy as np

# https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.dods?altitude%5B(29):1:(47)%5D%5B(-7):1:(37)%5D
source = Path(sys.argv[1]).read_bytes()
if (
    hashlib.sha256(source).hexdigest()
    != "616c9d82b5185bbf2b2b127f762287462dee997fb5c637c6b07e19627e9872aa"
):
    raise ValueError("Unexpected ETOPO1 subset")
# DAP2 XDR stores Int16 as big-endian Int32 after two copies of the count.
data = source.split(b"Data:\n", 1)[1]
values = np.frombuffer(data, dtype=">i4", count=1081 * 2641, offset=8).reshape(
    1081, 2641
)
# 0..160 encodes land and 161..255 the offshore relief used on the chart.
# Square-root quantisation keeps detail near sea level.
above = np.rint(2 * np.sqrt(np.maximum(values, 0))).clip(0, 160)
below = np.rint(np.sqrt(np.maximum(-values, 0))).clip(1, 95)
encoded = np.where(values < 0, 160 + below, above).astype(np.uint8)
output = (
    Path(__file__).resolve().parents[3]
    / "frontend/apps/ocean-lab/src/atlas/elevation.bin"
)
output.write_bytes(gzip.compress(encoded.tobytes(), mtime=0))
