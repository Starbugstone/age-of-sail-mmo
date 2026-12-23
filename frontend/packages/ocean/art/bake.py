"""Bake the original tileable water detail.
Run with uv run --with numpy --with pillow python bake.py. Only the resulting texture ships.
"""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).parent
rng = np.random.default_rng(17491)
# Periodic slope normal map. Spectral lobes give the capillaries a distinct wind direction.
size = 512
fx, fy = np.meshgrid(np.fft.fftfreq(size)*size, np.fft.fftfreq(size)*size)
r = np.hypot(fx, fy)
def field(power):
    signal = np.fft.fft2(rng.normal(size=(size,size))) * power
    img = np.fft.ifft2(signal).real
    return (img-img.mean()) / img.std()
# Two broad, overlapping octave sums. Slopes turn across scales and have no isolated carrier.
def octave_band(peak):
    return (r / peak) ** 1.5 * np.exp(-1.5 * (r / peak) ** 1.3)
long_band = field((octave_band(5)+.52*octave_band(13)) * (.55+.45*(fx/(r+.01))**2))
short_band = field((octave_band(22)+.38*octave_band(51)) * (.65+.35*((.6*fx+.8*fy)/(r+.01))**2))
height = long_band + .19*short_band
def slope(axis):
    d=np.roll(height,1,axis)-np.roll(height,-1,axis)
    return np.clip(.5+.18*d/d.std(),0,1)
froth = field(1 / (1 + (r/7)**1.9))
img=np.stack([slope(1),slope(0),np.clip(.5+.19*froth,0,1)],axis=-1)
Image.fromarray(np.uint8(img*255)).save(OUT/'water-detail.png')
