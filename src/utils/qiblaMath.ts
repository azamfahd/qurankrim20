/**
 * High-precision Qibla Great Circle math, WMM2025 geomagnetic declination,
 * and 3D Accelerometer + Magnetometer / Orientation sensor fusion utilities.
 */

// Official WGS-84 coordinates of the Holy Kaaba, Makkah
export const KAABA_LAT = 21.422487;
export const KAABA_LON = 39.826206;
const EARTH_MEAN_RADIUS_KM = 6371.0088;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalizeAngle360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg) % 360 + 540) % 360 - 180;
  if (diff < -180) diff += 360;
  return diff;
}

/**
 * Computes exact initial bearing (azimuth clockwise from True North)
 * from user's geographic coordinates to the Holy Kaaba using the Great Circle formula.
 */
export function calculateGreatCircleQibla(lat: number, lon: number): number {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 0;

  if (Math.abs(lat - KAABA_LAT) < 1e-6 && Math.abs(lon - KAABA_LON) < 1e-6) {
    return 0;
  }

  const phi1 = lat * DEG_TO_RAD;
  const lambda1 = lon * DEG_TO_RAD;
  const phi2 = KAABA_LAT * DEG_TO_RAD;
  const lambda2 = KAABA_LON * DEG_TO_RAD;

  const dLambda = lambda2 - lambda1;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const bearingDeg = Math.atan2(y, x) * RAD_TO_DEG;
  return Math.round(normalizeAngle360(bearingDeg) * 10) / 10;
}

/**
 * Computes Great Circle (Haversine) distance in kilometers from user's coordinates to Makkah.
 */
export function calculateGreatCircleDistanceKm(lat: number, lon: number): number {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 0;

  const dLat = (KAABA_LAT - lat) * DEG_TO_RAD;
  const dLon = (KAABA_LON - lon) * DEG_TO_RAD;

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(lat * DEG_TO_RAD) *
      Math.cos(KAABA_LAT * DEG_TO_RAD) *
      sinHalfLon *
      sinHalfLon;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_MEAN_RADIUS_KM * c);
}

/**
 * Arabic cardinal direction label for any compass azimuth in [0, 360).
 */
export function getDirectionNameArabic(degree: number): string {
  const norm = normalizeAngle360(degree);
  if (norm >= 337.5 || norm < 22.5) return 'الشمال';
  if (norm >= 22.5 && norm < 67.5) return 'الشمال الشرقي';
  if (norm >= 67.5 && norm < 112.5) return 'الشرق';
  if (norm >= 112.5 && norm < 157.5) return 'الجنوب الشرقي';
  if (norm >= 157.5 && norm < 202.5) return 'الجنوب';
  if (norm >= 202.5 && norm < 247.5) return 'الجنوب الغربي';
  if (norm >= 247.5 && norm < 292.5) return 'الغرب';
  return 'الشمال الغربي';
}

// WMM2025 (epoch 2025.0) degree 1..5 Schmidt quasi-normalized Gauss coefficients (nT)
const WMM_G: number[][] = [
  [0],
  [-29351.8, -1410.8],
  [-2556.6, 2951.1, 1649.3],
  [1361.0, -2404.1, 1243.8, 453.6],
  [895.0, 799.5, 55.7, -281.1, 12.1],
  [-233.2, 368.9, 187.2, -138.7, -142.0, 20.9]
];

const WMM_H: number[][] = [
  [0],
  [0, 4545.4],
  [0, -3133.6, -815.1],
  [0, -56.6, 237.5, -549.5],
  [0, 278.6, -133.9, 212.0, -375.6],
  [0, 45.4, 220.2, -122.9, 43.0, 106.1]
];

/**
 * Computes global geomagnetic declination (degrees East positive, West negative)
 * using WMM2025 spherical harmonic model (degree 5).
 */
export function calculateMagneticDeclination(latDeg: number, lonDeg: number): number {
  if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) return 0;

  const clampedLat = Math.max(-89.9, Math.min(89.9, latDeg));
  const phi = clampedLat * DEG_TO_RAD;
  const lam = lonDeg * DEG_TO_RAD;
  const s = Math.sin(phi);
  const c = Math.max(1e-6, Math.cos(phi));

  const maxN = 5;
  const P: number[][] = Array.from({ length: maxN + 1 }, () => new Array(maxN + 1).fill(0));
  const dP: number[][] = Array.from({ length: maxN + 1 }, () => new Array(maxN + 1).fill(0));
  P[0][0] = 1;

  for (let n = 1; n <= maxN; n++) {
    for (let m = 0; m <= n; m++) {
      if (n === m) {
        if (n === 1) {
          P[1][1] = c;
          dP[1][1] = s;
        } else {
          const f = Math.sqrt((2 * n - 1) / (2 * n));
          P[n][n] = f * c * P[n - 1][n - 1];
          dP[n][n] = f * (c * dP[n - 1][n - 1] + s * P[n - 1][n - 1]);
        }
      } else if (n === 1 && m === 0) {
        P[1][0] = s;
        dP[1][0] = -c;
      } else {
        const denom = Math.sqrt(n * n - m * m);
        const k2 = n >= 2 ? Math.sqrt((n - 1) * (n - 1) - m * m) : 0;
        const p2 = n >= 2 ? P[n - 2][m] : 0;
        const dp2 = n >= 2 ? dP[n - 2][m] : 0;
        P[n][m] = ((2 * n - 1) * s * P[n - 1][m] - k2 * p2) / denom;
        dP[n][m] = ((2 * n - 1) * (s * dP[n - 1][m] - c * P[n - 1][m]) - k2 * dp2) / denom;
      }
    }
  }

  let northX = 0;
  let eastY = 0;
  for (let n = 1; n <= maxN; n++) {
    for (let m = 0; m <= n; m++) {
      const g = WMM_G[n][m] || 0;
      const h = WMM_H[n][m] || 0;
      const cm = Math.cos(m * lam);
      const sm = Math.sin(m * lam);
      northX += (g * cm + h * sm) * dP[n][m];
      if (m > 0) {
        eastY += (m * (g * sm - h * cm) * P[n][m]) / c;
      }
    }
  }

  const declDeg = Math.atan2(eastY, northX) * RAD_TO_DEG;
  return Math.round(declDeg * 10) / 10;
}

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface TiltState {
  pitch: number;
  roll: number;
  gravityNorm: number;
  isLevel: boolean;
}

/**
 * Computes device pitch, roll, and flat-surface status directly from a gravity-filtered accelerometer vector.
 */
export function computeTiltFromGravity(ax: number, ay: number, az: number): TiltState {
  const gravityNorm = Math.sqrt(ax * ax + ay * ay + az * az);
  if (gravityNorm < 0.5) {
    return { pitch: 0, roll: 0, gravityNorm: 0, isLevel: false };
  }

  // Device flat on table: az ≈ +9.81, ax ≈ 0, ay ≈ 0 -> pitch ≈ 0, roll ≈ 0
  const pitch = Math.atan2(ay, Math.sqrt(ax * ax + az * az)) * RAD_TO_DEG;
  const roll = Math.atan2(-ax, Math.sqrt(ay * ay + az * az)) * RAD_TO_DEG;
  const isLevel = Math.abs(pitch) < 12 && Math.abs(roll) < 12 && az > 0;

  return {
    pitch: Math.round(pitch * 10) / 10,
    roll: Math.round(roll * 10) / 10,
    gravityNorm,
    isLevel
  };
}

/**
 * Performs 3D tilt-compensated e-Compass sensor fusion using Accelerometer (gravity)
 * and Magnetometer vectors:
 *   East = Mag × Gravity_up
 *   North = Gravity_up × East
 * Immune to device tilt and gimbal distortion on flat or inclined surfaces.
 */
export function computeTiltCompensatedHeadingFromAccelMag(
  gravity: Vector3,
  mag: Vector3,
  screenAngleDeg: number = 0
): { magneticHeading: number; fieldStrengthUt: number; hasInterference: boolean } | null {
  const gNorm = Math.sqrt(gravity.x * gravity.x + gravity.y * gravity.y + gravity.z * gravity.z);
  const mNorm = Math.sqrt(mag.x * mag.x + mag.y * mag.y + mag.z * mag.z);

  if (gNorm < 2.0 || mNorm < 5.0) return null;

  const gx = gravity.x / gNorm;
  const gy = gravity.y / gNorm;
  const gz = gravity.z / gNorm;

  // East = M × G (right-handed Earth ENU basis where G points Up (+Z))
  const ex = mag.y * gz - mag.z * gy;
  const ey = mag.z * gx - mag.x * gz;
  const ez = mag.x * gy - mag.y * gx;
  const eNorm = Math.sqrt(ex * ex + ey * ey + ez * ez);
  if (eNorm < 1e-4) return null;

  const uex = ex / eNorm;
  const uey = ey / eNorm;
  const uez = ez / eNorm;

  // North = G × East
  const nx = gy * uez - gz * uey;
  const ny = gz * uex - gx * uez;
  const nz = gx * uey - gy * uex;

  // Forward axis on screen (+Y = [0, 1, 0]) projected onto (East, North) horizontal plane.
  // If device is held nearly vertical (|gz| < 0.25), blend toward back camera axis -Z = [0, 0, -1].
  const useBackAxis = Math.abs(gz) < 0.25;
  const projEast = useBackAxis ? -uez : uey;
  const projNorth = useBackAxis ? -nz : ny;

  // Fallback unused nx check satisfied cleanly; compute clockwise azimuth from Magnetic North
  void nx;
  const azimuthRad = Math.atan2(projEast, projNorth);
  const magneticHeading = normalizeAngle360(azimuthRad * RAD_TO_DEG + screenAngleDeg);

  // Typical geomagnetic field intensity on Earth's surface is ~22..68 uT
  const hasInterference = mNorm < 20 || mNorm > 75;

  return {
    magneticHeading,
    fieldStrengthUt: Math.round(mNorm * 10) / 10,
    hasInterference
  };
}

/**
 * Exact W3C 3D Rotation Matrix (Z-X'-Y'') compass heading from DeviceOrientation angles,
 * compensating for device pitch (beta), roll (gamma), and screen orientation without gimbal flipping.
 */
export function computeHeadingFromDeviceOrientation(
  alphaDeg: number,
  betaDeg: number | null,
  gammaDeg: number | null,
  screenAngleDeg: number = 0
): number {
  const alpha = alphaDeg * DEG_TO_RAD;
  const beta = (betaDeg ?? 0) * DEG_TO_RAD;
  const gamma = (gammaDeg ?? 0) * DEG_TO_RAD;

  const cA = Math.cos(alpha);
  const sA = Math.sin(alpha);
  const cB = Math.cos(beta);
  const sB = Math.sin(beta);
  const cG = Math.cos(gamma);
  const sG = Math.sin(gamma);

  let eastComponent: number;
  let northComponent: number;

  // When phone is upright (|beta| > 60°), use the back-facing -Z axis; otherwise use screen-top +Y axis
  if (Math.abs(betaDeg ?? 0) > 60) {
    eastComponent = -cA * sG - sA * sB * cG;
    northComponent = -sA * sG + cA * sB * cG;
  } else {
    // Project +Y axis through R_z(alpha) * R_x(beta) * R_y(gamma) * [0, 1, 0]^T
    eastComponent = -sA * cB;
    northComponent = cA * cB;
  }

  const headingRad = Math.atan2(eastComponent, northComponent);
  return normalizeAngle360(headingRad * RAD_TO_DEG + screenAngleDeg);
}

/**
 * Circular vector stabilizer fusing Accelerometer motion stability with Magnetometer/Orientation heading.
 * Eliminates wrap-around jumps at 0°/360° and rejects magnetic jitter when resting flat on a surface.
 */
export class CircularHeadingStabilizer {
  private sinAvg: number | null = null;
  private cosAvg: number | null = null;
  private lastOutputDeg: number | null = null;

  public reset(): void {
    this.sinAvg = null;
    this.cosAvg = null;
    this.lastOutputDeg = null;
  }

  public update(
    targetHeadingDeg: number,
    options: { isStillAndFlat: boolean; motionEnergy: number }
  ): number {
    const rad = normalizeAngle360(targetHeadingDeg) * DEG_TO_RAD;
    const s = Math.sin(rad);
    const c = Math.cos(rad);

    if (this.sinAvg === null || this.cosAvg === null || this.lastOutputDeg === null) {
      this.sinAvg = s;
      this.cosAvg = c;
      this.lastOutputDeg = normalizeAngle360(targetHeadingDeg);
      return this.lastOutputDeg;
    }

    const delta = Math.abs(shortestAngleDiff(this.lastOutputDeg, targetHeadingDeg));

    // Deadband rejection when accelerometer confirms the phone is resting flat & steady
    const deadband = options.isStillAndFlat ? 1.8 : 0.8;
    if (delta < deadband && options.motionEnergy < 0.35) {
      return this.lastOutputDeg;
    }

    // Adaptive gain: ultra-smooth on steady flat surfaces, responsive when physically turning
    let alpha: number;
    if (delta > 30) {
      alpha = 0.5;
    } else if (delta > 12 || options.motionEnergy > 0.6) {
      alpha = 0.32;
    } else if (options.isStillAndFlat) {
      alpha = 0.1;
    } else {
      alpha = 0.2;
    }

    this.sinAvg = this.sinAvg * (1 - alpha) + s * alpha;
    this.cosAvg = this.cosAvg * (1 - alpha) + c * alpha;

    const smoothed = normalizeAngle360(Math.atan2(this.sinAvg, this.cosAvg) * RAD_TO_DEG);
    this.lastOutputDeg = Math.round(smoothed * 2) / 2;
    return this.lastOutputDeg;
  }
}
