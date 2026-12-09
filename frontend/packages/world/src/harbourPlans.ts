/** Local offsets are metres to the right of, and inland from, the charted quay. Turns are clockwise degrees. */
interface HarbourPlan {
  houses: readonly (readonly [kind: string, side: number, inland: number, turn: number])[];
  lane: readonly (readonly [number, number])[];
  trees: readonly (readonly [number, number])[];
  walls: readonly (readonly [number, number])[];
}

export const velastraPlan: HarbourPlan = {
  houses: [
    ['white-house', 10, 21, 5],
    ['long-house', 27, 18, -11],
    ['ochre-house', 6, 35, -8],
    ['white-house', 25, 34, -18],
    ['ochre-house', -3, 50, 12],
    ['white-house', 13, 50, 7],
    ['long-house', -17, 61, 23],
    ['white-house', -32, 78, 32],
    ['ochre-house', -19, 80, 16],
    ['long-house', -35, 91, 20],
    ['white-house', 20, 76, -14],
    ['ochre-house', 36, 65, -4],
    ['white-house', 15, 95, 31],
    ['long-house', -9, 101, 12],
    ['ochre-house', 36, 91, -8],
  ],
  lane: [
    [0, 25],
    [0, 41],
    [-10, 54],
    [-24, 59],
    [-33, 71],
    [-25, 78],
    [-6, 70],
    [-4, 76],
    [15, 85],
  ],
  trees: [
    [19, 61],
    [-27, 69],
    [-30, 67],
    [-31, 85],
    [8, 84],
    [12, 87],
    [31, 55],
    [43, 82],
    [-37, 99],
    [-43, 91],
    [17, 103],
    [-21, 93],
    [28, 75],
    [24, 70],
  ],
  walls: [
    [17, 27],
    [-23, 72],
    [5, 68],
  ],
};

export const torreGrigiaPlan: HarbourPlan = {
  houses: [
    ['warehouse', -20, 13, -8],
    ['warehouse', 19, 14, 3],
    ['long-house', -36, 53, -5],
    ['ochre-house', 18, 46, 16],
    ['warehouse', -5, 51, -11],
    ['white-house', -25, 69, 21],
    ['ochre-house', 8, 69, -4],
    ['white-house', 33, 62, 18],
    ['long-house', -9, 86, 17],
    ['white-house', 27, 92, 10],
  ],
  lane: [
    [0, 14],
    [5, 18],
    [29, 25],
    [31, 34],
    [8, 43],
    [-15, 47],
    [-23, 58],
    [4, 64],
    [-5, 82],
    [0, 98],
  ],
  trees: [
    [-37, 66],
    [21, 78],
    [-21, 88],
    [19, 102],
    [9, 104],
    [-17, 104],
  ],
  walls: [
    [-6, 40],
    [19, 55],
    [-15, 96],
  ],
};
