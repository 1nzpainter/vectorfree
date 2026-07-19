import { useId, useEffect, useRef } from 'react';

// The exact path data from public/logo.svg — two subpaths: top shape + bottom shape
const LOGO_PATH =
  'M 26.250 140.662 C 23.573 141.743, 25.268 145.470, 31.562 152.339 C 38.745 160.178, 50.584 177.148, 59.230 192 C 62.272 197.225, 67.570 206.225, 71.002 212 C 74.434 217.775, 81.077 229.025, 85.764 237 C 90.451 244.975, 97.899 257.532, 102.316 264.905 C 106.732 272.277, 111.541 280.602, 113.001 283.405 C 114.462 286.207, 118.154 292.558, 121.206 297.519 C 124.258 302.479, 131.907 315.529, 138.204 326.519 C 144.501 337.508, 153.278 352.575, 157.708 360 C 162.139 367.425, 171.860 384.141, 179.312 397.148 C 186.763 410.154, 195.307 424.779, 198.299 429.648 C 201.290 434.516, 206.783 443.900, 210.506 450.500 C 214.229 457.100, 221.405 469.475, 226.454 478 C 231.502 486.525, 239.828 500.700, 244.957 509.500 C 250.085 518.300, 256.324 528.875, 258.821 533 C 261.318 537.125, 265.143 543.650, 267.321 547.500 C 269.500 551.350, 274.306 559.675, 278.002 566 C 281.697 572.325, 286.516 580.650, 288.710 584.500 C 290.904 588.350, 296.423 597.575, 300.975 605 C 305.528 612.425, 311.154 621.875, 313.479 626 C 315.804 630.125, 319.275 636.200, 321.191 639.500 C 357.874 702.665, 359.647 705.253, 369.479 709.998 C 376.880 713.569, 388.403 713.358, 395.982 709.513 C 402.534 706.188, 408.522 700.006, 414.397 690.500 C 419.043 682.981, 437.174 652.367, 449.041 632 C 453.047 625.125, 458.083 616.575, 460.232 613 C 467.933 600.187, 477.364 584.304, 483.984 573 C 487.687 566.675, 495.355 553.850, 501.022 544.500 C 506.689 535.150, 513.878 523, 516.997 517.500 C 520.116 512, 523.670 505.925, 524.895 504 C 527.978 499.156, 538.971 480.780, 547.028 467 C 550.726 460.675, 559.137 446.500, 565.719 435.500 C 572.300 424.500, 580.569 410.332, 584.093 404.015 C 590.924 391.770, 592.604 389.798, 621 360.701 C 636.528 344.789, 651.154 332.420, 664.779 323.675 C 672.509 318.713, 689.823 309.709, 694 308.478 C 695.375 308.073, 698.571 306.700, 701.102 305.428 C 706.993 302.468, 736.601 294.002, 741.087 293.994 C 742.964 293.991, 746.199 293.517, 748.277 292.940 C 756.172 290.747, 777.210 289.719, 828 289.042 C 891.474 288.197, 893.667 287.891, 915 276.889 C 925.262 271.598, 938.485 260.802, 944.261 253 C 953.957 239.904, 982.325 192.245, 985.040 184.489 C 990.633 168.512, 981.596 149.269, 965.500 142.881 L 959.500 140.500 883 140.591 C 840.925 140.640, 803.125 140.649, 799 140.611 C 736.628 140.024, 638.861 140.700, 630 141.779 C 605.585 144.754, 589.321 150.640, 570 163.493 C 551.621 175.719, 539.844 189.404, 522.497 218.687 C 517.671 226.834, 510.691 238.450, 506.987 244.500 C 503.282 250.550, 498.220 259.100, 495.738 263.500 C 493.256 267.900, 486.605 279.150, 480.959 288.500 C 475.313 297.850, 469.300 307.879, 467.597 310.786 C 465.893 313.693, 461.607 320.893, 458.071 326.786 C 454.534 332.679, 448.649 342.675, 444.991 349 C 441.333 355.325, 436.297 363.650, 433.800 367.500 C 431.302 371.350, 428.022 376.953, 426.511 379.950 C 425 382.948, 422.747 386.998, 421.504 388.950 C 420.261 390.903, 412.152 404.425, 403.484 419 C 394.816 433.575, 387.042 446.287, 386.207 447.250 C 383.191 450.729, 381.439 449.326, 374.968 438.250 C 371.514 432.337, 366.793 424.350, 364.477 420.500 C 362.162 416.650, 351.802 398.875, 341.456 381 C 331.110 363.125, 320.321 344.675, 317.481 340 C 308.693 325.536, 294.762 302.061, 279.499 276 C 270.696 260.969, 258.954 240.831, 253.553 231.500 C 232.467 195.073, 226.662 186.627, 214.465 174.626 C 199.640 160.039, 178.859 148.110, 161.500 144.221 C 142.950 140.065, 141.706 139.998, 83.940 140.079 C 52.898 140.122, 26.938 140.385, 26.250 140.662 M 682 407.065 C 661.016 409.724, 636.419 421.700, 621.542 436.500 C 611.483 446.506, 609.849 448.854, 591.602 479.500 C 576.267 505.256, 571.950 512.381, 558.406 534.288 C 554.058 541.322, 549.431 548.972, 548.123 551.288 C 542.425 561.387, 537.339 569.888, 533.937 575 C 531.924 578.025, 529.087 582.852, 527.633 585.727 C 526.179 588.602, 522.854 594.312, 520.245 598.416 C 512.913 609.945, 501.413 629.112, 499.494 633 C 498.544 634.925, 494.307 642.125, 490.078 649 C 479.936 665.489, 461.830 695.472, 455.959 705.500 C 453.383 709.900, 446.793 720.925, 441.314 730 C 419.804 765.629, 419.077 767.104, 415.973 781.500 C 413.562 792.675, 413.564 794.243, 415.999 806 C 418.283 817.029, 424.408 830.169, 436.742 850.500 C 448.625 870.088, 453.356 877.988, 456.503 883.500 C 464.806 898.043, 471.433 903.018, 482.446 902.978 C 496.344 902.928, 501.441 897.528, 522.544 860.500 C 526.305 853.900, 531.035 846.025, 533.054 843 C 535.074 839.975, 538.094 834.787, 539.766 831.471 C 541.438 828.155, 546.756 819.155, 551.584 811.471 C 556.411 803.787, 563.621 791.813, 567.606 784.862 C 571.590 777.912, 578.371 766.564, 582.675 759.646 C 586.979 752.728, 592.975 742.710, 596 737.386 C 599.025 732.061, 603.663 724.358, 606.306 720.268 C 608.949 716.177, 612.549 710.189, 614.306 706.960 C 616.063 703.732, 619.223 698.482, 621.330 695.295 C 625.352 689.210, 633.723 675.292, 644.964 656 C 652.087 643.775, 674.168 606.855, 680.847 596 C 699.479 565.722, 723.627 552.049, 761 550.617 C 783.037 549.772, 803.034 544.029, 814.998 535.108 C 835.927 519.503, 840.178 514.074, 864.796 471.516 C 876.752 450.846, 877.998 447.766, 877.999 438.876 C 878 434.603, 877.331 429.355, 876.478 426.937 C 874.095 420.185, 867.967 412.850, 861.899 409.490 L 856.500 406.500 772.500 406.370 C 726.300 406.299, 685.575 406.612, 682 407.065';

const SAMPLES  = 600; // resolution for bottom/closest searches
const DURATION = 6000; // ms per subpath

/** Split the compound path into its two subpaths. */
function splitSubpaths(d: string): [string, string] {
  const second = d.indexOf('M ', d.indexOf('M ') + 1);
  return [d.slice(0, second).trim(), d.slice(second).trim()];
}

function makePath(d: string): SVGPathElement {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  return p;
}

/** Length offset of the point with the maximum Y on a path (= visual bottom). */
function bottomOffset(path: SVGPathElement): number {
  const total = path.getTotalLength();
  let maxY = -Infinity, best = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const len = (i / SAMPLES) * total;
    const pt  = path.getPointAtLength(len);
    if (pt.y > maxY) { maxY = pt.y; best = len; }
  }
  return best;
}

/** Length offset of the point on `path` closest to `target`. */
function closestOffset(path: SVGPathElement, target: { x: number; y: number }): number {
  const total = path.getTotalLength();
  let minD2 = Infinity, best = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const len = (i / SAMPLES) * total;
    const pt  = path.getPointAtLength(len);
    const d2  = (pt.x - target.x) ** 2 + (pt.y - target.y) ** 2;
    if (d2 < minD2) { minD2 = d2; best = len; }
  }
  return best;
}

interface Props {
  className?: string;
  alt?: string;
}

export function LogoTracer({ className, alt = 'VectorFree' }: Props) {
  const raw      = useId();
  const uid      = raw.replace(/[^a-zA-Z0-9]/g, '');
  const filterId = `lg-${uid}`;

  const circleRef = useRef<SVGCircleElement>(null);
  const rafRef    = useRef<number>(0);
  const startRef  = useRef<number | null>(null);

  useEffect(() => {
    const [d1, d2] = splitSubpaths(LOGO_PATH);
    const p1 = makePath(d1);
    const p2 = makePath(d2);
    const len1 = p1.getTotalLength();
    const len2 = p2.getTotalLength();

    // Phase 0 starts at the visual bottom of shape 1 (max Y)
    const off1 = bottomOffset(p1);
    const endPt1 = p1.getPointAtLength(off1); // where shape-1 loop ends (same as start)

    // Phase 1 starts at the point on shape 2 closest to that bottom point
    const off2 = closestOffset(p2, endPt1);
    const endPt2 = p2.getPointAtLength(off2); // where shape-2 loop ends

    // For the next cycle, shape-1 start closest to where shape-2 ended.
    // We always restart from the bottom (off1), but re-find on each loop if needed.
    // For simplicity we keep off1 fixed — the bottom of shape 1 is well-defined.
    void endPt2; // not used further; dot jumps back to off1 seamlessly at cycle boundary

    const CYCLE = DURATION * 2;

    function tick(ts: number) {
      if (startRef.current === null) startRef.current = ts;
      const elapsed = (ts - startRef.current) % CYCLE;

      let pt: { x: number; y: number };
      if (elapsed < DURATION) {
        // Trace shape 1 starting from its bottom
        const t   = elapsed / DURATION;
        const pos = (off1 + t * len1) % len1;
        pt = p1.getPointAtLength(pos);
      } else {
        // Trace shape 2 starting from the closest point to shape-1's bottom
        const t   = (elapsed - DURATION) / DURATION;
        const pos = (off2 + t * len2) % len2;
        pt = p2.getPointAtLength(pos);
      }

      if (circleRef.current) {
        circleRef.current.setAttribute('cx', String(pt.x));
        circleRef.current.setAttribute('cy', String(pt.y));
      }
      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <div className={`relative inline-flex shrink-0 ${className ?? ''}`}>
      <img src="/logo.svg" alt={alt} className="w-full h-full" />

      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 1024 1016"
        xmlns="http://www.w3.org/2000/svg"
        style={{ overflow: 'visible' }}
      >
        <defs>
          <filter id={filterId} x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="18" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <circle ref={circleRef} r="14" fill="white" opacity="0.95" filter={`url(#${filterId})`} />
      </svg>
    </div>
  );
}
