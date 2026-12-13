"""Blender 5.2 background build of the miniature skyline kit. Dimensions in town metres."""
import bpy
import math
from math import cos, sin, tau
from pathlib import Path
from random import Random

root = Path(__file__).resolve().parents[3]
output = root / "frontend/apps/ocean-lab/public/assets/world/landmarks"
output.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
stone, marble, brick, lead, tile, recess, gold = (0xe4c28e, 0xffebc3, 0xb46748, 0x52686c, 0x913e29, 0x372c29, 0xe7a542)
verts, faces, colors = [], [], []
rng = Random(1650)


def face(col, *points):
    faces.append(tuple(range(len(verts), len(verts) + len(points))))
    verts.extend(points)
    brightness = rng.uniform(.86, 1)
    colors.append(tuple(brightness * ((col >> shift) & 255) / 255 for shift in (16, 8, 0)) + (1,))


def box(col, x, y, z, w, d, h, a=0):
    def corner(i, j, k):
        return x + i*w/2*cos(a) - j*d/2*sin(a), y + i*w/2*sin(a) + j*d/2*cos(a), z + h*k
    rings = [[corner(i,j,k) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]] for k in (0,1)]
    face(col, *reversed(rings[0]))
    face(col, *rings[1])
    for i in range(4):
        face(col, rings[0][i-1], rings[0][i], rings[1][i], rings[1][i-1])


def turn(col, x, y, z, r, h, top=None, n=24):
    top = r if top is None else top
    def point(i, radius, height):
        return (x + radius*cos(i*tau/n), y + radius*sin(i*tau/n), height)
    for i in range(n):
        face(col, point(i,r,z), point(i+1,r,z), point(i+1,top,z+h), point(i,top,z+h))
    face(col, *(point(i,top,z+h) for i in range(n)))


def finish(name, lean=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x + z*lean, y, z) for x,y,z in verts], [], faces)
    assert not mesh.validate(), name
    color = mesh.color_attributes.new(name="Limewash", type='BYTE_COLOR', domain='CORNER')
    for poly, value in zip(mesh.polygons, colors):
        for i in poly.loop_indices:
            color.data[i].color_srgb = value
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.calc_loop_triangles()
    print(name, len(mesh.loop_triangles), "triangles")
    verts.clear()
    faces.clear()
    colors.clear()


def arcade(z, radius, count, h, ry=None):
    ry = ry or radius
    for i in range(count):
        a = i*tau/count
        x,y = radius*cos(a), ry*sin(a)
        turn(marble,x,y,z,.17,h,n=8)
        turn(stone,x,y,z+h-.3,.2,.3,.32,n=8)
        box(stone,x,y,z+h,.9,1.3*radius*tau/count,.45,a)


def minaret(x,y,h):
    turn(stone,x,y,0,.92,h*.21,.65)
    turn(marble,x,y,h*.21,.61,h*.57,.45)
    turn(stone,x,y,h*.65,.52,1,1.02)
    turn(marble,x,y,h*.65+1,1,.48)
    turn(lead,x,y,h*.78,.59,h*.22,.035)
    turn(gold,x,y,h,.09,.75,.035)


# Athens before the loss of the roof in 1687.
for i in range(4):
    box(stone,0,0,i*.53,16-i*.6,26-i*.6,.54)
box(0xb19474,0,0,2.1,9,18,6)
for i in range(8):
    for j in range(17):
        if i not in (0,7) and j not in (0,16):
            continue
        x,y = (i-3.5)*1.76,(j-8)*1.39
        turn(marble,x,y,2.12,.52,5.55,.39,12)
        turn(stone,x,y,7.67,.43,.32,.64)
        box(marble,x,y,7.99,1.2,1.2,.26)
box(marble,0,0,8.25,13.95,23.9,1.18)
for sign in [-1,1]:
    y = sign*12
    face(stone,(-7,y,9.43),(7,y,9.43),(0,y,11.7))
    for j in range(28):
        box(stone,j*.49-6.65,y,8.55,.18,.16,.68)
    for j in range(48):
        a = j*.51-12.24
        face(tile,(sign*7.3,a,9.43),(sign*7.3,a+.51,9.43),(0,a+.51,11.78),(0,a,11.78))
minaret(-5,9,16)
finish("parthenon")

# Domed nave, galleries, half domes and four minarets.
box(brick,0,0,0,21,17,8)
box(stone,0,0,8,14,14,5)
for x,y,r,z in [(0,0,7,13),(-7,0,4.6,8),(7,0,4.6,8),(0,6,3,7),(0,-6,3,7)]:
    turn(stone,x,y,z,r,1)
    for j in range(8):
        turn(lead,x,y,z+1+j*r*.1,r*math.sqrt(1-(j/8)**2),r*.1,max(.02,r*math.sqrt(1-((j+1)/8)**2)))
    turn(gold,x,y,z+1+r*.8,.21,1,.05)
    for j in range(28):
        a=j*tau/28
        box(recess,x+r*cos(a),y+r*sin(a),z+.14,.12,.32,.75,a)
for s in [-1,1]:
    for k in [-1,1]:
        minaret(s*11.7,k*9.4,24)
    for i in range(-9,10):
        for z in [2,5.3]:
            box(recess,i,8.51*s,z,.48,.1,1.48)
finish("sophia")

for i in range(8):
    z=i*3.1
    turn(stone,0,0,z,5 if i<7 else 4,.46)
    turn(0xbfa783,0,0,z+.46,4.08 if i<7 else 3.18,2.64)
    arcade(z+.45,4.66 if i<7 else 3.69,24 if i<7 else 16,2.3)
turn(marble,0,0,24.8,4,.4)
finish("pisa",.085)

for name in ["campanile","lanterna"]:
    bell=name=="campanile"
    for z,w,h in ([(0,5,24)] if bell else [(0,6,13),(13,4,10)]):
        box(brick if bell else 0xbca88e,0,0,z,w,w,h)
        for i in range(4):
            a=i*tau/4
            for j in [-1,0,1]:
                x,y = w*.5, j*w*.26
                box(0x9d5037 if bell else stone,x*cos(a)-y*sin(a),y*cos(a)+x*sin(a),z+.5,.18,.25,h-1,a)
            for k in range(2,int(h),4):
                box(recess,w*.51*cos(a),w*.51*sin(a),z+k,.18,.35,.8,a)
        box(marble,0,0,z+h-.32,w+1,w+1,.65)
    if bell:
        box(recess,0,0,24,4.7,4.7,4)
        for i in range(6):
            for side in (-1,1):
                for x,y in [(side*2.52,i-2.5),(i-2.5,side*2.52)]:
                    turn(marble,x,y,24,.23,4,n=8)
        box(marble,0,0,28,5.9,5.9,2)
        turn(0x518378,0,0,30,4.12,8,.06,4)
        turn(gold,0,0,38,.22,1.4,.1)
    else:
        turn(lead,0,0,23,1.77,.55)
        turn(0xffcc66,0,0,23.55,1.34,2)
        for i in range(12):
            turn(lead,1.34*cos(i*tau/12),1.34*sin(i*tau/12),23.55,.08,2,n=6)
        turn(lead,0,0,25.55,1.78,1.63,.18)
        for s in [-1,1]:
            box(marble,0,s*3.11,8,2.5,.1,2.7)
            box(tile,0,s*3.2,8.9,2.51,.1,.6)
            box(tile,0,s*3.21,8,.59,.1,2.7)
    finish(name)

def tower(x,y,r,h,col):
    turn(col,x,y,0,r*1.14,2,r)
    turn(col,x,y,2,r,h-3)
    turn(stone,x,y,h-1,r,1,r*1.12)
    turn(marble,x,y,h,r*1.12,.45)
    for i in range(18):
        a=i*tau/18
        box(col,x+r*cos(a),y+r*sin(a),h+.45,.48,.2*r,.86,a)
        if i%2==0:
            for z in range(3,h-1,4):
                box(recess,x+r*cos(a),y+r*sin(a),z,.1,.23,1.09,a)

for name in ['qaitbay','nuovo']:
    col = stone if name=='qaitbay' else 0xa68263
    box(col,0,0,0,20,16,11)
    for s in [-1,1]:
        for i in range(-9,10):
            box(col,i,s*7.75,11,.59,.48,.73)
            for y in range(2,11,3):
                box(recess,i,s*8.01,y,.3,.1,1.08)
        for k in [-1,1]:
            tower(9.4*s,7.4*k,2.4 if name=='qaitbay' else 3.65,13,col)
        box(marble,0,s*8.25,0,4.6,.6,10 if name=='nuovo' else 5.8)
        box(recess,0,s*8.6,0,2.5,.15,4.2)
        if name=='nuovo':
            tower(3.9,s*8,2.9,12,col)
    finish(name)

tower(0,0,5,14,0xc8ae8a)
tower(0,0,3.3,18,stone)
finish("white-tower")

# The surviving two-storey oval wall of the arena.
for z in [0,4.6]:
    arcade(z,14,48,4.15,10)
    for i in range(48):
        a=i*tau/48
        box(stone,14*cos(a),10*sin(a),z,.85,.82,4.2,a)
        for k in range(1,8):
            b=a+k*tau/(48*8)
            h=1.36-math.sqrt(max(0,1-((k-4)/4)**2))
            box(stone,14*cos(b),10*sin(b),z+4.16-h,.75,.25,h,b)
finish("arena")


def curtain(x, y, w, d, h, color=stone):
    box(color,x,y,0,w,d,h)
    box(marble,x,y,h-.6,w+.4,d+.45,.45)
    for s in [-1,1]:
        count = max(2,round(w/1.35))
        for i in range(count):
            u = x+w*((i+.5)/count-.5)
            box(color,u,y+s*(d/2-.2),h,.68,.44,.94)
            if i%2:
                box(recess,u,y+s*d/2,h-2.6,.21,.11,.95)


def portal(x, y, h, w):
    for s in [-1,1]:
        box(marble,x,s*y,0,w+1,.6,h+.5)
        box(recess,x,s*(y+.36),0,w,.2,h)
        for i in range(13):
            a = (i-6)*math.pi/14
            box(marble,x+(w+.5)*.5*sin(a),s*y,h+(w+.5)*.5*cos(a),.54,.75,.53)


# The polygonal flanks at Valencia and paired round towers at Rhodes.
for name in ['serranos','marine-gate']:
    curtain(0,0,26,4,9)
    portal(0,2,5,4)
    for s in [-1,1]:
        if name == 'marine-gate':
            tower(s*5,0,3.8,14,stone)
        else:
            turn(stone,s*6,0,0,4.4,14,n=6)
            for z in [6,12,14]:
                turn(marble,s*6,0,z,4.7,.45,n=6)
            for j in range(12):
                a=tau*j/12
                box(stone,s*6+4*cos(a),4*sin(a),14.45,.82,.86,1,a)
                box(recess,s*6+4.18*cos(a),4.18*sin(a),9,.53,.26,1.3,a)
        box(tile,0,s*2.35,7,.97,.2,1.32)
    finish(name)

curtain(0,0,24,4,8)
tower(0,0,6,9,stone)
tower(0,0,4.5,15,stone)
finish('minceta')

for name in ['maniace','if','koules','monastir','sousse']:
    width = 17 if name=='if' else 22
    h = {'if':10, 'koules':7, 'sousse':8}.get(name,9)
    curtain(0,0,width,14,h)
    portal(0,7,3.6,2.4)
    for i,(x,y) in enumerate([(-1,1),(1,1),(1,-1),(-1,-1)]):
        if name=='koules':
            if i==0:
                turn(0xc5ac86,-10,0,0,7.5,h)
                turn(stone,-10,0,h,7.7,.5)
            continue
        if name=='if' and i==2:
            continue
        watch = i==0 and name in ('monastir','sousse')
        radius = 3.2 if name=='if' else 1.95
        height = 16 if name=='if' and i==0 else h+1
        tower(x*(width/2-.5),y*6.5,radius,height,stone)
        if watch:
            turn(stone,-10,6,8,1.7,11,1.25)
            turn(marble,-10,6,19,1.9,.65)
            turn(stone,-10,6,19.65,1.15,2,.77)
            if name=='monastir':
                curtain(4,0,7,9,13)
    finish(name)

curtain(-5,0,14,4,6)
curtain(2,0,9,9,16,0xc3a17b)
curtain(9,0,5,4,10)
finish('homage')

for i in range(4):
    curtain(6*i-10,0,6,5,6+2*i,0xc49c73)
    curtain(6*i-11,0,3.7,6,7+2*i,0xba875d)
portal(-4,2.5,4,2)
finish('alcazaba')

turn(stone,0,0,0,7,7,n=8)
turn(brick,0,0,7,7,9,n=8)
for i in range(8):
    a=tau*(i+.5)/8
    for j in [-1,0,1]:
        x,y=6.47*cos(a)-j*1.65*sin(a),6.47*sin(a)+j*1.65*cos(a)
        box(brick,x,y,16,.91,1,1.34,a)
        for z in [3,8,13]:
            box(recess,x,y,z,.17,.3,1.13,a)
finish('kizil')

box(stone,0,0,0,4.4,4.4,5)
for i in range(8):
    a=i*tau/8
    x,y=1.28*cos(a),1.28*sin(a)
    turn(brick,x,y,5,.65,15,n=12)
    for z in [5,17,19]:
        turn(0x267481,x,y,z,.68,.34,n=12)
turn(stone,0,0,20,1.92,1,2.55)
turn(marble,0,0,21,2.55,.65)
turn(brick,0,0,21.65,1.15,3)
turn(lead,0,0,24.65,1.28,5,.07)
finish('yivli')

# The palace seafront arcade, octagonal mausoleum and belfry of Split.
box(stone,0,0,0,29,12,7)
for s in [-1,1]:
    for i in range(-9,10):
        box(recess,1.45*i,6.03*s,3.4,1.2,.1,2.8)
        turn(marble,1.45*i+.69,6.27*s,3.2,.18,3.3,n=8)
    box(marble,0,6.2*s,6.58,29,.92,.35)
turn(stone,4,0,7,5,6,n=8)
turn(tile,4,0,13,5.2,3,.12,8)
for z in [7,10,13,16,19]:
    box(recess,-4,0,z,3.1,3.1,3)
    box(marble,-4,0,z,4.2,4.2,.45)
    for j in range(4):
        for s in [-1,1]:
            turn(stone,-4+j*1.2-1.8,s*1.8,z,.19,3,n=8)
turn(tile,-4,0,22,3,5,.07,4)
finish('split')

for name in ['mar','john','nicola']:
    color = marble if name=='nicola' else stone
    box(color,0,0,0,16,19,12)
    box(color,0,0,12,10,19,2)
    for s in [-1,1]:
        if name=='mar':
            turn(stone,8*s,0,0,2,20,n=8)
            turn(marble,8*s,0,20,2.14,.55,n=8)
            for z in [6,10,14,18]:
                turn(marble,8*s,0,z,2.11,.25,n=8)
        else:
            h = 15 if name=='john' else 11+s
            box(color,7*s,0,0,4.2,20,h)
            box(marble,7*s,0,h,4.6,20.44,.41)
            for k in [-1,1]:
                for j in [-1,1]:
                    box(recess,7*s+j*.66,10*k,h-2.85,.86,.18,2.22)
        box(marble,0,s*9.58,6,10.2,.55,.49)
        for i in [-1,1]:
            box(marble,i*4.4,s*9.6,0,.51,.73,13)
            box(recess,i*3,s*9.54,7,.67,.22,4)
        if name!='john':
            for j in range(24):
                a,b=tau*j/24,tau*(j+1)/24
                face(0x304c5d,(0,9.58*s,10),(2.18*cos(a),9.58*s,10+2.18*sin(a)),(2.18*cos(b),9.58*s,10+2.18*sin(b)))
                box(marble,2.23*cos(a),9.6*s,9.7+2.23*sin(a),.58,.27,.6)
        else:
            box(recess,0,9.55*s,8,1.85,.24,2.96)
            box(marble,0,10*s,7,5,1.65,.45)
    portal(0,9.6,3.65,2.64)
    finish(name)

# Independent files keep unrelated skylines out of the visitor's scene.
for obj in bpy.context.scene.objects:
    obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(output / (obj.name + '.glb')), export_format='GLB',
                              use_selection=True, export_materials='NONE',
                              export_vertex_color='ACTIVE', export_yup=True)
    obj.select_set(False)
