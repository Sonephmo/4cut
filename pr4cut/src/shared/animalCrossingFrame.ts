/** Shared preview/print layout in the supplied 960 × 1440 design coordinates. */
export const AC_FRAME = {
  width: 960,
  height: 1440,
  background: "#52C482",
  photo: { x: 48, y: 51, w: 863, h: 1034 },
  logo: { x: 208.9, y: 1091.54, w: 551.94, h: 310.46 },
  logoSrc: "animal-crossing/logo-background.png",
  font: "Animal Crossing Logo",
  textColor: "#FEFEE9",
  // Letter centers measured on the sign at 400 × 225.
  signWidth: 400,
  signHeight: 225,
  letters: [
    { char: "모", x: 115, y: 79, size: 35 },
    { char: "여", x: 169, y: 83, size: 35 },
    { char: "봐", x: 218, y: 80, size: 35 },
    { char: "요", x: 268, y: 82, size: 35 },
    { char: "피", x: 77, y: 147, size: 46 },
    { char: "알", x: 152, y: 147, size: 46 },
    { char: "의", x: 227, y: 147, size: 46 },
    { char: "숲", x: 315, y: 148, size: 46 },
  ],
} as const;
