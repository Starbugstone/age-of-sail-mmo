"""Pack the NOAA ETOPO1 land elevations used for the rolling sailing mesh."""
import gzip
import hashlib
from pathlib import Path
import sys
import numpy as np

# https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.dods?altitude%5B(29):1:(47)%5D%5B(-7):1:(37)%5D
source = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(source).hexdigest() != "616c9d82b5185bbf2b2b127f762287462dee997fb5c637c6b07e19627e9872aa":
    raise ValueError("Unexpected ETOPO1 subset")
# DAP2 XDR stores Int16 as big-endian Int32 after two copies of the count.
data = source.split(b"Data:\n", 1)[1]
values = np.frombuffer(data, dtype=">i4", count=1081 * 2641, offset=8).reshape(1081, 2641)
# Retain a generous apron inland from the water. Samples are about 1.5 x 1.9 km.
coastal = values <= 0
for _ in range(12):
    mask = np.pad(coastal, 1)
    coastal = np.logical_or.reduce([mask[y:y+1081, x:x+2641] for x in range(3) for y in range(3)])
metres = np.where(coastal, np.maximum(values, 0), 0)
# Square-root quantisation favours the low relief visible from a deck.
encoded = np.rint(3 * np.sqrt(metres)).astype(np.uint8)
output = Path(__file__).resolve().parents[3] / "frontend/apps/ocean-lab/src/atlas/elevation.bin"
output.write_bytes(gzip.compress(encoded.tobytes(), mtime=0))
