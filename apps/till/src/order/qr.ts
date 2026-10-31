// The size of the order's QR code and its quiet zone, as numbers Vitest can check.
//
// A QR code is a square of "modules" (the small black or white squares): 21 × 21 for the
// smallest version 1, four more per version up to 177 × 177. A scanner finds the code by its
// three corner squares and needs a light border around them, the quiet zone; the standard asks
// for at least 4 modules of it. Without it the camera may read the card or screen edge next to
// the code as part of it and give up.
//
// react-native-qrcode-svg picks the version from the payload, so the module count is not known
// here. The quiet zone is therefore computed for the LARGEST possible module, i.e. the smallest
// code (21 modules): 4 of those modules wide. Any bigger version has smaller modules, so the
// same border is then more than 4 of them (ours, `zahln://pay?order=ord_` + 16 characters, is
// version 3 with 29 modules: about 5.5).

/** Side of the code itself (the modules), in dp. Big enough to scan from a phone held at arm's length. */
export const QR_CODE_SIZE = 360;

/** The quiet zone the QR standard asks for, in modules. */
export const QUIET_ZONE_MODULES = 4;

/** Modules per side of the smallest QR code (version 1). */
export const SMALLEST_QR_MODULES = 21;

/** Modules per side of QR version `version` (1–40). */
export function modulesOf(version: number): number {
  return 17 + 4 * version;
}

/** The white border around a code of `codeSize` dp: at least 4 modules for any version. */
export function quietZoneFor(codeSize: number): number {
  return Math.ceil((QUIET_ZONE_MODULES * codeSize) / SMALLEST_QR_MODULES);
}
