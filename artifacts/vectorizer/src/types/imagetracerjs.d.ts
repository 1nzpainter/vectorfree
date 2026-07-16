declare module 'imagetracerjs' {
  export interface TracerOptions {
    ltres?: number;
    qtres?: number;
    pathomit?: number;
    rightangleenhance?: boolean;
    colorsampling?: number;
    numberofcolors?: number;
    mincolorratio?: number;
    colorquantcycles?: number;
    layering?: number;
    strokewidth?: number;
    linefilter?: boolean;
    scale?: number;
    roundcoords?: number;
    viewbox?: boolean;
    desc?: boolean;
    blurradius?: number;
    blurdelta?: number;
    pal?: Array<{ r: number; g: number; b: number; a: number }>;
  }

  const ImageTracer: {
    imagedataToSVG(imageData: ImageData, options?: TracerOptions | string): string;
    checkoptions(options?: TracerOptions | string): Required<TracerOptions>;
  };

  export default ImageTracer;
}
