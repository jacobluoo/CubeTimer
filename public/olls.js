// One algorithm for each of the 57 ways the top can look before OLL, by its usual number.
// The numbers were checked against https://solvethecube.com/algorithms; test/suggest.test.js checks that each case is there once.
export const OLLS = {
  1: "R U2 R2 F R F' U2 R' F R F'", 2: "F R U R' U' F' Fw R U R' U' Fw'", 3: "Fw R U R' U' Fw' U' F R U R' U' F'", 4: "Fw R U R' U' Fw' U F R U R' U' F'",
  5: "Rw' U2 R U R' U Rw", 6: "Rw U2 R' U' R U' Rw'", 7: "Rw U R' U R U2 Rw'", 8: "Rw' U' R U' R' U2 Rw",
  9: "R U R' U' R' F R2 U R' U' F'", 10: "R U R' U R' F R F' R U2 R'", 11: "Rw U R' U R' F R F' R U2 Rw'", 12: "F R U R' U' F' U F R U R' U' F'",
  13: "F U R U' R2 F' R U R U' R'", 14: "R' F R U R' F' R F U' F'", 15: "Rw' U' Rw R' U' R U Rw' U Rw", 16: "Rw U Rw' R U R' U' Rw U' Rw'",
  17: "R U R' U R' F R F' U2 R' F R F'", 18: "Rw U R' U R U2 Rw2 U' R U' R' U2 Rw", 19: "M U R U R' U' M' R' F R F'", 20: "Rw U R' U' M2 U R U' R' U' M'",
  21: "R U R' U R U' R' U R U2 R'", 22: "R U2 R2 U' R2 U' R2 U2 R", 23: "R2 D R' U2 R D' R' U2 R'", 24: "Rw U R' U' Rw' F R F'", 25: "F' Rw U R' U' Rw' F R", 26: "R U2 R' U' R U' R'", 27: "R U R' U R U2 R'",
  28: "Rw U R' U' M U R U' R'", 29: "R U R' U' R U' R' F' U' F R U R'", 30: "F R' F R2 U' R' U' R U R' F2", 31: "R' U' F U R U' R' F' R", 32: "L U F' U' L' U L F L'",
  33: "R U R' U' R' F R F'", 34: "R U R2 U' R' F R U R U' F'", 35: "R U2 R2 F R F' R U2 R'", 36: "L' U' L U' L' U L U L F' L' F", 37: "F R' F' R U R U' R'", 38: "R U R' U R U' R' U' R' F R F'",
  39: "L F' L' U' L U F U' L'", 40: "R' F R U R' U' F' U R", 41: "R U R' U R U2 R' F R U R' U' F'", 42: "R' U' R U' R' U2 R F R U R' U' F'",
  43: "F' U' L' U L F", 44: "F U R U' R' F'", 45: "F R U R' U' F'", 46: "R' U' R' F R F' U R", 47: "F' L' U' L U L' U' L U F", 48: "F R U R' U' R U R' U' F'",
  49: "Rw U' Rw2 U Rw2 U Rw2 U' Rw", 50: "Rw' U Rw2 U' Rw2 U' Rw2 U Rw'", 51: "F U R U' R' U R U' R' F'", 52: "R U R' U R U' B U' B' R'",
  53: "Rw' U' R U' R' U R U' R' U2 Rw", 54: "Rw U R' U R U' R' U R U2 Rw'", 55: "R U2 R2 U' R U' R' U2 F R F'", 56: "Rw U Rw' U R U' R' U R U' R' Rw U' Rw'", 57: "R U R' U' M' U R U' Rw'",
};
