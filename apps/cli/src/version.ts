declare const __PCB_VERSION__: string | undefined;

export const productVersion = typeof __PCB_VERSION__ === 'string' ? __PCB_VERSION__ : '0.1.0';
