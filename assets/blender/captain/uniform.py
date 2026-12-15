"""Tailoring and limb anatomy for the Velastra captain."""

from math import cos, sin, sqrt, tau

from workshop import clamp, loft, mix, sample, stud, surface, sweep, vertex


def hand(s, side):
    # The open side faces the leg. The index leads, little finger curls furthest
    # towards the palm and the thumb rests across the index. All lengths in mm.
    def palm(x, y, z, t, i):
        ridge = sin(4 * t + 0.3)
        return x + s * (1.8 * ridge + 0.12 * (z - 51)), y, z, 0.84 + 0.13 * s * sin(t) + 0.04 * ridge

    wrist = "Wrist" + side
    loft("Skin", wrist, [
        (764, s * 281, 56, 13, 30), (773, s * 283, 52, 18, 40),
        (783, s * 285, 51, 22, 43), (810, s * 283, 50, 23, 41),
        (837, s * 282, 46, 22, 36), (862, s * 282, 39, 23, 32),
        (876, s * 282, 34, 24, 34), (922, s * 281, 23, 31, 39)
    ], 18, palm)
    for digit, (z, length, radius, bend) in enumerate([(84, 76, 10.1, 21), (63, 83, 10.4, 28),
                                                       (42, 78, 9.7, 33), (22, 63, 8.5, 37)]):
        root = 782 + max(0, digit - 1) * 3
        path = []
        for t, curve, size, v in [(0, 0, 1.16, 0.82), (0.12, -0.07, 1, 1), (0.33, 0, 0.89, 0.92),
                                  (0.45, 0.09, 0.94, 1), (0.54, 0.19, 0.85, 0.81),
                                  (0.73, 0.47, 0.8, 0.94), (0.81, 0.61, 0.74, 0.85),
                                  (0.93, 0.85, 0.7, 0.93), (1, 1, 0.36, 0.8)]:
            x = 285 + (z - 51) * 0.11 - bend * curve
            path.append((x * s, root - t * length, z + t * (5 - digit * 3),
                         radius * size, radius * size, v))
        def knuckles(y):
            curl = clamp((root - y) / 24)
            return {wrist: 1 - curl, "Fingers" + side: curl}
        sweep("Skin", wrist, path, axis=(s, 0, 0), n=8, bind=knuckles)
    sweep("Skin", wrist, [
        (s * 279, 837, 65, 17, 15), (s * 270, 814, 80, 17, 16),
        (s * 265, 798, 91, 14, 14), (s * 259, 784, 99, 12, 12),
        (s * 257, 771, 101, 11, 11), (s * 257, 760, 98, 9, 10),
        (s * 258, 754, 95, 5, 5)
    ], axis=(s, 0, 0), n=10)


def sleeve(s, side):
    arm, elbow = "Arm" + side, "Elbow" + side

    def cloth(x, y, z, t, i):
        wrinkle = sin(i * 2.42 + 2.6 * cos(t + s * 0.3) + sin(3 * t))
        tension = sin(t * 5 + y * 0.01) + 0.7 * cos(t * 8 + sin(y * 0.03))
        delta = (4 if y < 1200 else 1.6) * wrinkle + 1.7 * tension
        return (x + delta * sin(t), y + 6 * cos(t + 0.45 * i), z + delta * cos(t),
                0.8 + 0.105 * tension + 0.13 * wrinkle + 0.09 * s * sin(t))

    sections = [
        (890, 282, 30, 43, 46), (961, 279, 12, 58, 60), (988, 275, 5, 55, 60),
        (1007, 274, -3, 62, 67), (1026, 271, -7, 59, 64), (1054, 269, -14, 63, 67),
        (1076, 266, -18, 57, 64), (1093, 264, -19, 63, 68), (1117, 261, -21, 64, 71),
        (1139, 257, -19, 60, 67), (1161, 255, -16, 66, 73), (1192, 250, -10, 64, 73),
        (1244, 242, -5, 69, 77), (1314, 230, -1, 72, 81), (1363, 222, -2, 72, 82),
        (1405, 211, -2, 76, 82), (1435, 205, -4, 74, 77), (1459, 203, -8, 62, 68),
        (1475, 198, -9, 47, 53), (1483, 192, -10, 26, 34),
    ]
    rows = []
    for y, x, z, w, d in sections:
        blend = clamp((y - 1067) / 102)
        rows.append((y, x * s, z, w, d, {arm: blend, elbow: 1 - blend}))
    loft("Coat", arm, rows, 22, cloth)
    # Turned facings and ruffled shirt cuffs.
    def frill(x, y, z, t, i):
        r = 3.8 * cos(10 * t + i * 0.22)
        return x + r * sin(t), y + 5 * sin(t * 5 + s), z + r * cos(t), 0.76 + 0.055 * r

    loft("Linen", elbow, [(847, s * 282, 42, 35, 44), (854, s * 282, 40, 43, 48),
                          (878, s * 282, 33, 40, 46), (899, s * 282, 27, 38, 42)], 32, frill)
    cuff = [(872, 53, 59), (878, 58, 62), (948, 70, 72), (968, 74, 76), (977, 72, 73)]

    def facing(x, y, z, t, i):
        return x, y + 11 * cos(t) - s * 5 * sin(t), z, 0.87 + 0.1 * sin(t * 4 + y / 80)

    def cut(y, extra=0):
        w, d = sample(cuff, y)
        return y, (282 - 0.03 * (y - 870)) * s, 33 - (y - 870) * 0.28, w + extra, d + extra

    loft("Sash", elbow, [cut(y) for y, _, _ in cuff], 20, facing)
    for y, h in [(881, 3), (893, 1.7), (964, 3.5)]:
        loft("Gold", elbow, [cut(y - h, 1), cut(y + h, 1)], 20, facing)
    for y in (902, 924, 946):
        _, x, z, w, d = cut(y)
        stud("Gold", elbow, x + s * w * 0.84, y, z + d * 0.5, 6, 8, 7, n=8)
    hand(s, side)


def leg(s, side):
    thigh, shin, foot = "Thigh" + side, "Shin" + side, "Foot" + side
    # A close-fitting knee, fabric gathered into the boot, fuller over the seat.
    def pleat(x, y, z, t, i):
        r = sin(2.5 * i + 2 * cos(t) + s * sin(t)) + 0.6 * sin(t * 6 + y * 0.02)
        return x + 3 * r * sin(t), y + 11 * sin(t + i * 0.7), z + 4 * r * cos(t), 0.75 + 0.15 * r

    rows = []
    for y, x, z, w, d in [
        (389, 109, 11, 56, 59), (437, 108, 16, 68, 69), (452, 107, 18, 64, 69),
        (469, 107, 17, 71, 77), (491, 107, 17, 68, 74), (518, 106, 13, 69, 77),
        (539, 106, 11, 74, 79), (557, 105, 8, 72, 76), (587, 103, 6, 74, 79),
        (633, 102, 3, 75, 88), (738, 96, 1, 84, 95), (833, 91, -2, 88, 98),
        (882, 87, -4, 88, 103), (938, 82, -4, 84, 99), (993, 80, 0, 81, 94)
    ]:
        bend = clamp((528 - y) / 81)
        seat = clamp((y - 813) / 138)
        rows.append((y, x * s, z, w, d, {shin: bend, thigh: 1 - bend - seat, "Hips": seat}))
    loft("Breeches", thigh, rows, 20, pleat)
    # Last: narrow heel, inside arch, full ball, toe spring. Shaft flows into instep.
    def leather(x, y, z, t, i):
        front = cos(t)
        lift = clamp((z - 130) / 68)
        foot_shape = clamp((110 - y) / 48)
        x += s * max(z, 0) * 0.113 * foot_shape
        x += sin(t) * foot_shape * (7 * front - 6 * sin(4 * t + 0.6 * s) ** 2 + 5)
        y += lift * 9 * foot_shape
        fold = sin(i * 2.8 + 1.5 * front + 1.2 * s * sin(t))
        r = 3.4 * fold * clamp((y - 82) / 32) * clamp((245 - y) / 54)
        return x + r * sin(t), y, z + r * front, 0.81 + 0.047 * r + 0.11 * lift

    x = s * 117
    rows = []
    for y, centre, z, w, d in [
        (17, 117, 61, 54, 137), (28, 117, 62, 56, 139), (42, 117, 62, 56, 138),
        (57, 117, 59, 54, 133), (67, 117, 48, 52, 119), (79, 117, 25, 50, 97),
        (96, 117, 12, 49, 80), (115, 117, 4, 49, 69), (132, 117, 2, 54, 67),
        (151, 116, 2, 50, 63), (166, 115, 2, 55, 68), (183, 115, 2, 51, 63),
        (212, 114, 0, 54, 66), (266, 113, -6, 59, 70), (315, 112, -5, 66, 75),
        (351, 111, 1, 69, 77), (412, 109, 11, 67, 73), (440, 109, 16, 65, 69)
    ]:
        b = clamp((y - 57) / 72)
        rows.append((y, centre * s, z, w, d, {shin: b, foot: 1 - b}))
    loft("Boot", shin, rows, 22, leather)
    loft("Hide", foot, [(3, x, 63, 56, 141), (9, x, 63, 58, 143),
                        (20, x, 63, 58, 143), (24, x, 63, 56, 140)], 22, leather)
    loft("Boot", foot, [(0, x, -30, 47, 50), (12, x, -30, 49, 51)], 14)
    # Scalloped top, folded edge and spur strap.
    def turnover(a, b, c, t, i):
        return a, b + 12 * cos(t) + 6 * s * sin(t), c, 0.77 + 0.09 * sin(4 * t + s)
    x = s * 109
    loft("Hide", shin, [(368, x, 9, 79, 81), (379, x, 9, 81, 83), (433, x, 14, 76, 80),
                        (445, x, 15, 77, 82), (449, x, 15, 74, 78)], 20, turnover)
    loft("Boot", shin, [(377, x, 9, 82, 84), (384, x, 9, 82, 84)], 20, turnover)
    # Rolled edge, centre-back piping and a riveted pull tab on the turned boot.
    loft("Boot", shin, [(437, x, 15, 78, 82), (443, x, 15, 79, 83)], 20, turnover)
    sweep("Hide", shin, [(s * a, y, z, 3.2, 2.8) for a, y, z in
                         [(115, 163, -65), (114, 215, -67), (113, 266, -77),
                          (112, 315, -81), (111, 351, -77), (110, 381, -69)]],
          axis=(0, 0, -1), n=6, value=0.72)
    sweep("Boot", shin, [(s * 109, y, z, w, 4) for y, z, w in
                         [(393, -73, 6), (403, -73, 12), (434, -69, 12),
                          (447, -65, 11), (449, -56, 10)]], axis=(0, 0, -1), n=6)
    stud("Gold", shin, s * 109, 405, -77, 4.5, 5, 3, n=7)
    loft("Hide", shin, [(142, 116 * s, 1, 59, 73), (165, 116 * s, 1, 60, 74)], 20)
    stud("Gold", shin, s * 174, 153, 20, 6, 11, 13)


def make_uniform():
    for s, side in [(-1, "L"), (1, "R")]:
        sleeve(s, side)
        leg(s, side)
    coat()
    for s, side in [(-1, "L"), (1, "R")]:
        tails(s, side)
        lapel(s)
        yoke(s)
    cravat()
    belt()
    satchel()


# Half breadth, centre and depth of the doublet from hips to the stand of the collar.
BODY = [
    (905, 186, -1, 123), (951, 183, 0, 122), (1006, 175, 0, 120),
    (1050, 162, 2, 114), (1083, 157, 2, 111), (1111, 158, 3, 111),
    (1134, 161, 3, 113), (1160, 162, 2, 113), (1205, 170, 1, 117),
    (1268, 184, 1, 126), (1325, 199, 2, 132), (1371, 212, 3, 130),
    (1412, 222, 0, 124), (1444, 222, -5, 114), (1467, 207, -7, 100),
    (1487, 169, -5, 85), (1506, 116, -2, 74), (1524, 77, 4, 66),
]


def depth(x, y, back=False):
    w, z, d = sample(BODY, y)
    return z + (-1 if back else 1) * d * sqrt(max(0, 1 - (x / w) ** 2))


def coat():
    rows = []
    for i, (y, w, z, d) in enumerate(BODY):
        row = []
        hip = clamp((1090 - y) / 85)
        for j in range(44):
            t = j * tau / 44
            diagonal = sin(i * 2.45 + cos(t * 3 + i * 0.3) * 3)
            gather = cos(t * 10 + y / 75) + 0.65 * sin(t * 15 + i * 0.6)
            tuck = clamp((1260 - y) / 148)
            r = 1.7 * gather + 3.5 * tuck * diagonal
            v = 0.82 + 0.105 * gather + 0.17 * tuck * diagonal + 0.06 * cos(t)
            row.append(vertex((w + r) * sin(t), y, z + (d + r) * cos(t), v,
                              {"Hips": hip, "Spine": 1 - hip}))
        rows.append(row)
    surface("Coat", "Spine", rows, closed=True, caps=True)
    # Ochre waistcoat peeks between the turned fronts.
    rows = []
    for y, w in [(1052, 30), (1111, 34), (1205, 50), (1268, 62), (1325, 71),
                 (1371, 80), (1412, 91), (1444, 101), (1467, 97), (1490, 72)]:
        row = []
        for j in range(-6, 7):
            x = j * w / 6
            row.append(vertex(x, y, depth(x, y) + 7, 0.86 + 0.12 * sin(j * 2 + y / 80)))
        rows.append(row)
    surface("Breeches", "Spine", rows)
    for y in range(1108, 1311, 40):
        stud("Gold", "Spine", 0, y, depth(0, y) + 10, 5, 5, 4, n=8)


def lapel(s):
    # Width and roll of each facing. Stagger the notch where the collar turns.
    cut = [(1064, 16, 44), (1111, 20, 54), (1160, 27, 68), (1205, 35, 83),
           (1268, 47, 102), (1325, 56, 122), (1371, 65, 138), (1412, 78, 151),
           (1421, 80, 128), (1444, 83, 146), (1467, 79, 137), (1487, 66, 116),
           (1505, 55, 96)]
    rows = []
    for y, inner, outer in cut:
        row = []
        for u, roll, tone in [(0, 10, 0.58), (0.06, 18, 1), (0.24, 20, 0.95),
                              (0.63, 14, 0.8), (0.96, 13, 0.96), (1, 4, 0.57)]:
            x = s * mix(inner, outer, u)
            row.append(vertex(x, y, depth(x, y) + roll, tone))
        rows.append(row)
    surface("Coat", "Spine", rows, flip=s < 0)
    for u, size, roll in [(0.12, 3, 20), (0.89, 1.6, 14)]:
        path = []
        for y, inner, outer in cut:
            x = s * mix(inner, outer, u)
            path.append((x, y, depth(x, y) + roll, size, size))
        sweep("Gold", "Spine", path, n=6)
    for y in (1111, 1160, 1205, 1268, 1325, 1371, 1412):
        a, b = sample(cut, y)
        x = s * mix(a, b, 0.56)
        stud("Gold", "Spine", x, y, depth(x, y) + 17, 8, 8.5, 5.2, n=8)
    # Rear seams over the shoulder blades.
    seam = [(1065, 73), (1160, 88), (1268, 98), (1325, 110), (1371, 124),
            (1412, 145), (1444, 169), (1467, 180)]
    sweep("Coat", "Spine", [(s * x, y, depth(x, y, True) - 2, 4, 4) for y, x in seam],
          axis=(0, 0, -1), n=6, value=0.56)


def yoke(s):
    # Two cords follow the shape of the shoulder blade under the leather baldric.
    # The buttoned tab straddles the set-in sleeve, rather than swinging with the arm.
    cut = [(0, 1371), (35, 1377), (69, 1388), (103, 1405), (136, 1422),
           (153, 1438), (174, 1451), (190, 1458)]
    for mat, lift, size, tint in [("Coat", 0, 5.2, 0.51), ("Gold", 6, 2.5, 0.88)]:
        sweep(mat, "Spine", [(s * x, y + lift, depth(x, y + lift, True) - 3.5, size, size)
                             for x, y in cut], axis=(0, 0, -1), n=7, value=tint)
    cap = [(101, 1508, 18), (120, 1505, 29), (154, 1500, 31),
           (190, 1491, 37), (219, 1484, 37), (239, 1473, 32),
           (252, 1460, 23), (258, 1450, 7)]
    sweep("Coat", "Spine", [(s * x, y, -6, w + 3, 8) for x, y, w in cap],
          axis=(0, 1, 0), n=12, value=0.59)
    for edge in (-1, 1):
        sweep("Gold", "Spine", [(s * x, y + 3, -6 + edge * w, 3.5, 3.5)
                                for x, y, w in cap], axis=(0, 1, 0), n=7)
    stud("Gold", "Spine", s * 123, 1513, -6, 10, 5, 10)
    for x, y, w in cap[3:5]:
        sweep("Gold", "Spine", [(s * x, y + h, -6 + k * w, 3.4, 2.8)
                                 for k, h in [(-1, 3), (-0.6, 7), (0, 9), (0.6, 7), (1, 3)]],
              axis=(0, 1, 0), n=6, value=0.91)


def cravat():
    loft("Skin", "Head", [(1480, 0, 8, 62, 64, {"Neck": 1}),
                          (1531, 0, 7, 54, 53, {"Neck": 0.45, "Head": 0.55}),
                          (1582, 0, 9, 54, 55), (1628, 0, 9, 59, 67)], 20)

    def collar(x, y, z, t, i):
        return x, y - 31 * cos(t), z, 0.84 + 0.08 * sin(t * 4)

    loft("Coat", "Spine", [(1462, 0, 0, 103, 91), (1511, 0, 0, 97, 88),
                           (1544, 0, 0, 92, 83)], 28, collar)
    loft("Gold", "Spine", [(1536, 0, 0, 94, 85), (1541, 0, 0, 94, 85)], 28, collar)

    def twist(x, y, z, t, i):
        return x, y + 6 * sin(t * 2 + i * 0.45), z, 0.8 + 0.1 * sin(i * 2.7 + t)

    loft("Linen", "Spine", [(1498, 0, 14, 73, 82), (1514, 0, 17, 74, 81),
                            (1521, 0, 18, 69, 78), (1534, 0, 18, 72, 81),
                            (1542, 0, 17, 69, 74), (1550, 0, 14, 72, 81)], 22, twist)
    for s in (-1, 1):
        def pleats(x, y, z, t, i):
            r = sin(6 * t + y / 33)
            return x, y + 5 * sin(t + i), z + 2.8 * r * cos(t) ** 2, 0.78 + 0.19 * r
        loft("Linen", "Spine", [
            (1292 + s * 31, 12 * s, 147, 9, 8), (1330 + s * 27, 18 * s, 150, 25, 13),
            (1371, 21 * s, 148, 29, 17), (1412, 22 * s, 139, 34, 20),
            (1444, 20 * s, 124, 26, 19), (1473, 11 * s, 106, 20, 17),
            (1499, 8 * s, 98, 14, 18),
        ], 20, pleats)
    loft("Linen", "Spine", [(1459, 0, 106, 21, 17), (1478, 0, 107, 31, 26),
                            (1498, 0, 99, 35, 25), (1516, 0, 86, 28, 17)], 16, twist)
    stud("Gold", "Spine", 0, 1469, 133, 10, 13, 5)


def tails(s, side):
    # Vented skirts. The opening widens at the front for the advancing thigh.
    # Anchor the top to the belt and let the back split open below the seat.
    rows, edge, hem = [], [], []
    for y, w, d, start in [(553, 253, 175, 0.89), (563, 252, 175, 0.87),
                           (603, 242, 171, 0.79), (705, 223, 160, 0.63),
                           (792, 212, 156, 0.47), (886, 203, 147, 0.23),
                           (945, 192, 132, 0.09), (978, 186, 128, 0.04),
                           (1012, 179, 125, 0.02)]:
        row = []
        for j in range(25):
            u = j / 24
            t = mix(start, 3.14 - 0.038 * clamp((894 - y) / 311), u)
            flare = (1012 - y) / 460
            pleat = sin(26 * u + s * 0.45 + flare * 0.51) + 0.5 * sin(u * 59 + 0.75 * s)
            r = pleat * (3 + 9 * flare)
            x = s * (w + r) * sin(t)
            z = (d + r) * cos(t) - flare * 26 + 28 * flare * max(0, cos(t))
            h = y + flare ** 2 * (85 * (1 - u) ** 4 + 8 * pleat)
            tail = clamp((984 - y) / 112)
            thigh = tail * clamp(1.48 - 1.65 * u)
            weights = {"Hips": 1 - tail, "Tail" + side: tail - thigh, "Thigh" + side: thigh}
            row.append(vertex(x, h, z, 0.75 + 0.18 * pleat, weights))
            if j == 0:
                edge.append([vertex(x + s * k * cos(t), h, z + 2 - k * sin(t), 0.84, weights)
                             for k in (0, 5)])
            if y <= 563:
                if not j:
                    hem.append([])
                hem[-1].append(vertex(x + s * 2 * sin(t), h, z + 2 * cos(t),
                                      (0.31 if y == 553 else 0.67) + 0.075 * pleat, weights))
        rows.append(row)
    surface("Coat", "Hips", rows, flip=s < 0)
    surface("Gold", "Hips", edge, flip=s < 0)
    surface("Gold", "Hips", hem, flip=s < 0)


def belt():
    def diagonal(x, y, z, t, i):
        return x, y + 13 * sin(t) + 5 * sin(3 * t + 0.3 * i), z, 0.82 + 0.14 * sin(i * 3 + t)

    loft("Sash", "Hips", [(963, 0, 0, 196, 137), (983, 0, 0, 194, 139),
                          (1014, 0, 0, 189, 134), (1026, 0, 0, 188, 137),
                          (1041, 0, 0, 178, 129), (1054, 0, 0, 181, 133),
                          (1071, 0, 0, 172, 127)], 32, diagonal)
    loft("Hide", "Hips", [(962, 0, 0, 199, 141), (967, 0, 0, 202, 144),
                          (1003, 0, 0, 196, 143), (1007, 0, 0, 193, 139)], 32, diagonal)
    buckle = [(-37, 965), (-32, 960), (32, 966), (37, 971), (37, 1006), (32, 1010),
              (-32, 1004), (-37, 999), (-37, 965)]
    sweep("Gold", "Hips", [(x, y, 147, 4, 4) for x, y in buckle])
    sweep("Gold", "Hips", [(-32, 983, 148, 3, 3), (13, 986, 148, 3, 3)])
    # Rumpled tails of the knotted sash fall over the right hip.
    def sash_weights(y):
        thigh = clamp((984 - y) / 112)
        return {"Hips": 1 - thigh, "ThighR": thigh}

    for j in (0, 1):
        sweep("Sash", "Hips", [
            (130 + j * 9, 1045, 89, 15, 11), (139 + j * 10, 1024, 108, 16, 11),
            (140 + j * 13, 983, 117, 18, 8), (134 + j * 22, 936, 131, 19, 10),
            (122 + j * 30, 890, 145 - j * 18, 18, 8), (115 + j * 33, 827 + j * 44, 144 - j * 18, 15, 5),
            (107 + j * 41, 813 + j * 47, 147 - j * 19, 3, 2)
        ], value=0.97 - j * 0.23, bind=sash_weights)
    for x in (-61, 58):
        sweep("Hide", "Hips", [(x, 958, 134, 9, 4), (x, 978, 143, 9, 6),
                               (x, 1006, 138, 9, 4), (x, 1024, 126, 9, 3)])
    for x in (-47, 47, 126):
        inset = (x / 185) ** 2 * 73
        sweep("Hide", "Hips", [(x, y + 0.05 * x, z + inset, w, 6) for y, z, w in
                               [(941, -139, 6), (951, -146, 12), (975, -149, 12),
                                (1007, -147, 11), (1020, -131, 9)]], axis=(0, 0, -1), n=7)
        stud("Gold", "Hips", x, 955 + 0.05 * x, -152 + inset, 5, 6, 3, n=7)


def satchel():
    back = [(954, -123), (978, -118), (1004, -108), (1040, -93), (1071, -79), (1111, -55), (1160, -25), (1205, 0),
            (1268, 38), (1325, 71), (1371, 99), (1412, 124), (1444, 145),
            (1467, 158), (1480, 165)]
    rows, seams = [], [[], []]
    for y, centre in back:
        row = []
        hips = clamp((1090 - y) / 85)
        weights = {"Hips": hips, "Spine": 1 - hips}
        for j in range(-3, 4):
            x = centre + 8 * j
            z = depth(x, y, True) - 8 - 37 * hips + j * j * 0.38
            if y < 1060:
                z = sample([(954, -167), (978, -146), (1004, -133), (1040, -123)], y)[0] - j * 1.5
            row.append(vertex(x, y, z, 0.91 - 0.031 * j * j, weights))
            if abs(j) == 3:
                seams[int(j > 0)].append([vertex(x + k, y, z - 1.9, 0.85, weights) for k in (-2, 2)])
        rows.append(row)
    surface("Hide", "Spine", rows, flip=True)
    for seam in seams:
        surface("Boot", "Spine", seam, flip=True)
    # Turn over the shoulder and fasten the other end under the lapel.
    sweep("Hide", "Spine", [(156, 1464, -76, 19, 5), (165, 1483, -44, 21, 6),
                            (168, 1491, -12, 21, 5), (165, 1488, 24, 21, 5),
                            (157, 1473, 54, 22, 6), (136, 1441, 76, 19, 4)],
          axis=(0, 1, 0.32), n=10)
    stud("Gold", "Spine", 159, 1477, 56, 8, 7, 5)
    # A cast brass slide crosses the back strap.
    for sign in (-1, 1):
        sweep("Gold", "Spine", [(x + sign * 20, y, depth(x + sign * 20, y, True) - 13, 2.8, 3)
                                for x, y in [(13, 1222), (36, 1261)]])
    for y, x in [(1222, 13), (1242, 25), (1261, 36)]:
        sweep("Gold", "Spine", [(x + offset, y, depth(x + offset, y, True) - 13, 3, 3)
                                for offset in (-21, 0, 21)])
    # Fold-over leather flap with lighter gussets at the hips.
    loft("Hide", "Satchel", [(831, -112, -134, 56, 32), (841, -112, -138, 80, 41),
                          (864, -112, -139, 85, 44), (932, -112, -136, 83, 42),
                          (956, -112, -133, 78, 36), (965, -112, -129, 64, 32)])
    loft("Boot", "Satchel", [(890, -112, -171, 47, 16), (902, -112, -164, 74, 24),
                          (940, -112, -149, 84, 36), (963, -112, -143, 80, 33),
                          (972, -112, -133, 66, 23)])
    for s in (-1, 1):
        sweep("Hide", "Satchel", [(-112 + s * x, y, z, 2.3, 2.3) for x, y, z in
                                  [(0, 899, -189), (25, 899, -187), (49, 902, -183),
                                   (66, 912, -175), (74, 933, -166), (67, 959, -156)]],
              axis=(0, 0, -1), n=6, value=1.19)
        stud("Gold", "Satchel", -112 + s * 55, 917, -180, 4, 4, 3, n=7)
    sweep("Hide", "Satchel", [(-112, 869, -181, 11, 4), (-112, 889, -190, 13, 4),
                           (-112, 922, -189, 13, 5), (-112, 950, -184, 12, 4)])
    stud("Gold", "Satchel", -112, 894, -193, 10, 10, 5)
