"""Bake the original tileable water detail and hemispherical cloud lighting atlas.
Run with uv run --with numpy --with scipy --with numba --with pillow python bake.py.
Only the resulting textures ship. Coordinates across the atlas run north, east, south, west.
"""
from pathlib import Path
import math
import numpy as np
from numba import njit, prange
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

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

N,Z = 256,64
z,y,x = np.ogrid[:Z,:N,:N]
def noise(scale):
    v=gaussian_filter(rng.normal(size=(Z,N,N)).astype('f'),(scale*.65,scale,scale),mode='wrap')
    return v/v.std()
# A deck of discrete cellular towers, with a flatter condensation base and eroded edges.
bank=noise(19)*.64+noise(8)*.46+noise(3)*.25+noise(1.25)*.13+noise(.55)*.055
envelope=np.maximum((8-z)*.26,(z-18)*.063)
density=np.maximum(0,bank-envelope-.53).astype('f')
@njit
def lookup(v,x,y,z):
    if z<0 or z>=Z-1: return 0.
    ix=int(math.floor(x)); iy=int(math.floor(y)); iz=int(z)
    a=x-ix; b=y-iy; c=z-iz
    ix%=N; iy%=N; jx=(ix+1)%N; jy=(iy+1)%N
    p=(v[iz,iy,ix]*(1-a)+v[iz,iy,jx]*a)*(1-b)+(v[iz,jy,ix]*(1-a)+v[iz,jy,jx]*a)*b
    q=(v[iz+1,iy,ix]*(1-a)+v[iz+1,iy,jx]*a)*(1-b)+(v[iz+1,jy,ix]*(1-a)+v[iz+1,jy,jx]*a)*b
    return p*(1-c)+q*c
@njit(parallel=True)
def light(d):
    west=np.empty_like(d); top=np.empty_like(d)
    for k in prange(Z):
        for j in range(N):
            for i in range(N):
                a=b=0.
                for s in range(1,17):
                    l=s*2.7
                    a+=lookup(d,i-.90*l,j-.36*l,k+.22*l)
                    b+=lookup(d,i-.43*l,j-.23*l,k+.86*l)
                west[k,j,i]=math.exp(-a*.4)
                top[k,j,i]=math.exp(-b*.45)
    return west,top
@njit(parallel=True)
def render(d,west,top):
    w,h=2048,512
    out=np.zeros((h,w,3),np.uint8)
    for j in prange(h):
        elev=(.5+j)/h*math.pi/2
        for i in range(w):
            az=(i+.5)/w*math.pi*2
            vx=math.cos(elev)*math.sin(az); vy=math.cos(elev)*math.cos(az); vz=math.sin(elev)
            # Earth's curved deck limits the compressed cloud band at grazing incidence.
            dist=80/(vz+math.sqrt(vz*vz+.00036*80)) * 2
            trans=1.; low=high=0.
            for s in range(275):
                px=102+dist*vx; py=190+dist*vy; pz=-80+dist*vz+dist*dist*.00009
                step=0.8+dist*.0023
                if pz>=Z-1 or trans<.008: break
                den=lookup(d,px,py,pz)
                absorption=trans*(1-math.exp(-den*step*.32))
                if absorption>.00001:
                    low+=absorption*lookup(west,px,py,pz)
                    high+=absorption*lookup(top,px,py,pz)
                trans-=absorption; dist+=step
            opacity=1-trans
            out[h-1-j,i,0]=round(255*opacity)
            out[h-1-j,i,1]=round(255*low)
            out[h-1-j,i,2]=round(255*high)
    return out
west,top=light(density)
Image.fromarray(render(density,west,top)).save(OUT/'cloud-light.webp',lossless=True,method=6)
