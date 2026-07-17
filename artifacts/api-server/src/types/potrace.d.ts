declare module 'potrace' {
  interface TraceOptions {
    color?: string;
    background?: string;
    threshold?: number;
    blackOnWhite?: boolean;
    turdSize?: number;
    optCurve?: boolean;
    alphaMax?: number;
    optTolerance?: number;
    turnPolicy?: string;
  }

  interface PosterizeOptions extends TraceOptions {
    steps?: number;
    fillStrategy?: string;
    rangeDistribution?: string;
    colorCount?: number;
  }

  namespace Potrace {
    const THRESHOLD_AUTO: number;
  }

  namespace Posterizer {
    const FILL_MEAN: string;
    const RANGES_AUTO: string;
  }

  function trace(
    input: Buffer | string,
    options: TraceOptions,
    callback: (err: Error | null, svg: string) => void,
  ): void;
  function trace(
    input: Buffer | string,
    callback: (err: Error | null, svg: string) => void,
  ): void;

  function posterize(
    input: Buffer | string,
    options: PosterizeOptions,
    callback: (err: Error | null, svg: string) => void,
  ): void;
}
