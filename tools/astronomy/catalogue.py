"""Trim the pinned HYG 4.1 CSV to naked-eye stars, without downloading at runtime."""
import csv
import hashlib
import json
import math
import pathlib
import sys

source = pathlib.Path(sys.argv[1])
mas_to_rad = math.pi / (180 * 3600000)
rows = []
for star in csv.DictReader(source.open(encoding='utf-8')):
    if not star['hip'] or float(star['mag']) > 6:
        continue
    dec = math.radians(float(star['dec']))
    rows.append([
        int(star['hip']),
        round(float(star['ra']) * math.pi / 12, 9),
        round(dec, 9),
        float(star['mag']),
        float(star['ci'] or 0.65),
        round(float(star['pmra']) * mas_to_rad / max(0.00001, math.cos(dec)), 12),
        round(float(star['pmdec']) * mas_to_rad, 12),
    ])
rows.sort(key=lambda row: row[3])
destination = pathlib.Path(__file__).resolve().parents[2] / 'shared/data/astronomy/stars.json'
destination.write_text(json.dumps({
    'source': 'HYG 4.1, David Nash, CC BY-SA 4.0',
    'sourceUrl': 'https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/hygdata_v41.csv',
    'licenceUrl': 'https://creativecommons.org/licenses/by-sa/4.0/',
    'modifications': 'Hipparcos stars to magnitude 6; angular units converted to radians; numeric fields rounded; sorted by magnitude.',
    'revision': 'c7f7f883fe678cc7680169a50ccd7dcc49b060ce',
    'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'epoch': 2000,
    'columns': ['hip', 'raRad', 'decRad', 'magnitude', 'bv', 'raRadPerYear', 'decRadPerYear'],
    'stars': rows,
}, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'{len(rows)} stars, {destination.stat().st_size} bytes')
