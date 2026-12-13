"""Bake wind-wave packets and a hemisphere reflection lookup from the lab's own cloud atlas.
Run with uv run --with numpy --with scipy --with pillow python bake_sea.py.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

out = Path(__file__).parent
rng = np.random.default_rng(86455)
size = 384
y, x = np.indices((size, size))/size
def noise(width):
    a = gaussian_filter(rng.normal(size=x.shape),width,mode='wrap')
    return a/a.std()
# A periodic 154 m patch. Curvature and a group envelope interrupt the long crest lines.
u = x + .036*noise(28)
v = y + .021*noise(19)
height = np.zeros_like(x)
for k in range(4,17):
    for cross in rng.choice(np.arange(-k//2,k//2+1),3,replace=False):
        height += np.sin(2*np.pi*(k*u+cross*v)+rng.uniform(0,2*np.pi))/k**.8
height /= height.std()
sx=(np.roll(height,-1,1)-np.roll(height,1,1))*.5
sz=(np.roll(height,-1,0)-np.roll(height,1,0))*.5
group=noise(13)
coverage=np.clip((height-.58-group*.24)*1.32,0,1)*np.clip(.46+.36*group+.22*noise(3),0,1)
a=np.stack((.5-.16*sx/sx.std(),.5-.16*sz/sx.std(),coverage),axis=-1)
Image.fromarray(np.uint8(255*np.clip(a,0,1))).save(out/'wind-packets.webp',lossless=True)

# View-direction lookup for the same atlas the dome uses. Octahedral coordinates avoid two
# transcendental functions per water pixel. The reflected hemisphere occupies the entire square.
source=np.asarray(Image.open(out/'cloud-light.webp').convert('RGB')).astype(float)
q=(np.arange(256)+.5)/256*2-1
a,b=np.meshgrid(q,q)
dx=(a+b)*.5
dz=(a-b)*.5
dy=1-np.abs(dx)-np.abs(dz)
elevation=dy/np.sqrt(dx*dx+dy*dy+dz*dz)
h,w=source.shape[:2]
v=np.clip(h-.5-h*np.arcsin(np.clip(elevation,0,1))*2/np.pi,0,h-1)
u=(w*np.arctan2(dx,dz)/(2*np.pi)-.5)%w
rgb=np.stack([map_coordinates(c,[v,u],order=1,mode='grid-wrap') for c in source.transpose(2,0,1)],axis=-1)
Image.fromarray(np.uint8(rgb)).save(out/'reflected-clouds.webp',lossless=True)

# A 19.7 m tile between the capillaries and long wave packets. The blue channel
# carries a separate multiscale envelope for scraps of foam and disturbed water.
size = 192
freq = np.fft.fftfreq(size) * size
kx, kz = np.meshgrid(freq, freq)
radius = np.hypot(kx, kz)
def periodic_field(envelope):
    spectrum = np.fft.fft2(rng.normal(size=radius.shape)) * envelope
    values = np.fft.ifft2(spectrum).real
    return values / values.std()
# Spread the slope variance over windlets of several lengths. In two dimensions
# the gradient and number of modes together contribute r^4 per log-frequency bin.
r = np.maximum(1., radius)
def slope_band(centre, width):
    return np.exp(-.5*(np.log2(r/centre)/width)**2)
bands = slope_band(2.6,.55) + .82*slope_band(6.3,.55) + .55*slope_band(13.,.58)
# Long windlets have a broad angular spread. Shorter facets cross them obliquely.
# The separate bands interrupt continuous parallel ridges in grazing light.
oblique = (.71*kx + .70*kz) / r
direction = .35 + .38*(kx/r)**2 + .27*oblique**2
chop = periodic_field((radius > 1) * bands * direction / r**2)
sx = np.roll(chop,1,1) - np.roll(chop,-1,1)
sz = np.roll(chop,1,0) - np.roll(chop,-1,0)
# One normalization preserves the weaker crosswind slope. The WebGL upload
# flips the source rows, so the v derivative has the opposite sign.
slope_scale = .21/sx.std()
envelope = periodic_field(np.exp(-.5*((radius-2.6)/.7)**2) * (radius >= 1))
# Scatter bends across the drifting chop tile, with long axes aligned to downwind in world space.
along = .92*kx + .392*kz
across = -.392*kx + .92*kz
fibres = periodic_field(np.exp(-.5*((np.abs(across)-8)/3.2)**2-.5*(along/1.1)**2))
iy, ix = np.indices(chop.shape)
fibres = map_coordinates(fibres,[iy+2.7*envelope,ix-1.6*envelope],order=1,mode='grid-wrap')
streaks = np.clip(.30 + .16*fibres + .10*envelope,0,1)

# Break the foam into groups of different lengths. The 1/r weight accounts for
# the number of modes per octave. A broad lobe stretches the scraps downwind
# (the upload flips rows). Keep some of the long groups and trailing fibres.
wind_axis = (.92*kx - .392*kz)/r
scraps = periodic_field((radius > 1)*slope_band(5.2,1.)*(1.-.52*wind_axis**2)/r)
groups = scraps + .18*envelope + 1.6*streaks
# Redistribute the original values by rank to preserve coverage at every threshold.
foam = np.empty_like(envelope)
foam.flat[np.argsort(groups,axis=None)] = np.sort(envelope,axis=None)
channels = np.stack((.5+slope_scale*sx,.5-slope_scale*sz,.5+.21*foam,.25+.75*streaks),axis=-1)
Image.fromarray(np.uint8(255*np.clip(channels,0,1))).save(out/'wind-chop.webp',lossless=True)
