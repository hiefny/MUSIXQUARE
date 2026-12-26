/** A room's invite QR, drawn one way for room creation, the Connect tab and the demo. */

// The encoder is a lazy chunk outside the app shell: only a room needs it.
const importQrEncoder = () => import('qrcode');

let qrEncoderLoad: ReturnType<typeof importQrEncoder> | null = null;

// One shared load; a failed one is forgotten so the next attempt loads again.
function loadQrEncoder(): ReturnType<typeof importQrEncoder> {
  qrEncoderLoad ??= importQrEncoder().catch((error: unknown) => {
    qrEncoderLoad = null;
    throw error;
  });
  return qrEncoderLoad;
}

/** Starts the load early, so the QR is ready when a new room's code arrives. */
export function preloadInviteQrEncoder(): void {
  loadQrEncoder().catch(() => {
    /* drawInviteQr retries the load and its caller reports the failure */
  });
}

// Every drawing tries once more after a failed load. Drawings that failed
// together share the second load.
async function loadQrEncoderForDrawing(): ReturnType<typeof importQrEncoder> {
  try {
    return await loadQrEncoder();
  } catch {
    return loadQrEncoder();
  }
}

/** Resolves to a theme-coloured SVG for the room's link, or rejects. */
export async function drawInviteQr(code: string): Promise<SVGSVGElement> {
  const { default: QRCode } = await loadQrEncoderForDrawing();
  // Upper case fits the alphanumeric mode, which makes the smallest QR.
  const svgString = await QRCode.toString(`MUSIXQUARE.COM/${code}`, {
    type: 'svg',
    margin: 2,
    errorCorrectionLevel: 'L',
    color: {
      dark: '#000000',
      light: '#00000000', // Fully transparent background
    },
  });
  const holder = document.createElement('div');
  holder.innerHTML = svgString;
  const svg = holder.querySelector('svg');
  if (!svg) throw new Error('The QR encoder returned no SVG');

  svg.classList.add('qr-svg');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  return svg;
}
