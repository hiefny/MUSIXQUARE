import { t } from '../i18n/index.ts';
import type { DeviceInfo, DevicePlatform } from '../types/index.ts';

function shortDeviceCode(deviceId: string): string {
  const compact = deviceId.replace(/[^A-Za-z0-9]/g, '');
  return (compact.slice(-4) || deviceId.slice(-4) || '----').toUpperCase();
}

function devicePlatformName(platform: DevicePlatform | undefined): string | null {
  switch (platform) {
    case 'ios':
      return 'iOS';
    case 'android':
      return 'Android';
    case 'windows':
      return 'Windows';
    case 'macos':
      return 'macOS';
    case 'linux':
      return 'Linux';
    default:
      return null;
  }
}

/** The name of one device, for a person who has several in the room: "iOS device (A7F2)". */
export function deviceDisplayName(device: Pick<DeviceInfo, 'id' | 'devicePlatform'>): string {
  const platform = devicePlatformName(device.devicePlatform);
  const code = shortDeviceCode(device.id);
  // "Other" cannot stand where a brand name does: many languages would misspell it there.
  return platform
    ? t('connect.device_label', { platform, code })
    : t('connect.device_label_other', { code });
}
