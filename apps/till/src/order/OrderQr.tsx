// The order's QR code: the server's `qrPayload` (zahln://pay?order=ord_…) drawn as an SVG by
// react-native-qrcode-svg, on a white tile with the quiet zone around it (see qr.ts).
//
// Always black on white, whatever the theme's surface colour: scanners look for dark modules
// on a light background and measure the contrast between them. Pure black on pure white is the
// most contrast there is, and a tinted surface (our #FEFBFF) or a brand colour would only lower
// it. The white tile, not the screen, is also what makes the quiet zone white.
//
// react-native-qrcode-svg only computes the modules; react-native-svg draws them: as native
// views on Android and iOS (native code, hence the rebuilt dev client), and as a real <svg>
// element in the browser through react-native-web.
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { QR_CODE_SIZE, quietZoneFor } from './qr';

const QUIET_ZONE = quietZoneFor(QR_CODE_SIZE);

interface OrderQrProps {
  /** The server's qrPayload, unchanged: the student app parses exactly this text. */
  payload: string;
  /** What a screen reader says for the image: "QR code for order ord_…". */
  label: string;
}

export function OrderQr({ payload, label }: OrderQrProps) {
  return (
    <View
      // One element for screen readers: an image with a label, not an unlabelled SVG.
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={styles.tile}
    >
      <QRCode
        value={payload}
        size={QR_CODE_SIZE}
        // Error correction level M: about 15 % of the code may be dirty or hidden and it still
        // reads. H (30 %) would need a bigger version for the same text, so smaller modules at
        // the same size, which is harder for a phone camera; M is the usual choice for screens.
        ecl="M"
        color="#000000"
        backgroundColor="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { padding: QUIET_ZONE, backgroundColor: '#FFFFFF', alignSelf: 'center' },
});
