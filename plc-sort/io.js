// Siemens-style I/O table (spec section 5). desc is UI copy (Spanish).

export const INPUTS = Object.freeze([
  { addr: 'I0.0', sym: 'START', desc: 'Pulsador de marcha (NA)' },
  { addr: 'I0.1', sym: 'STOP', desc: 'Pulsador de parada (NC)' },
  { addr: 'I0.2', sym: 'ESTOP', desc: 'Parada de emergencia (NC, enclavada)' },
  { addr: 'I0.3', sym: 'RESET', desc: 'Pulsador de reset' },
  { addr: 'I0.4', sym: 'S1_PRESENT', desc: 'S1 presencia de pieza (capacitivo)' },
  { addr: 'I0.5', sym: 'S2_METAL', desc: 'S2 pieza metálica (inductivo)' },
  { addr: 'I0.6', sym: 'S3_RED', desc: 'S3 pieza roja (óptico difuso)' },
  { addr: 'I0.7', sym: 'MAG_NOT_EMPTY', desc: 'Almacén con piezas' },
  { addr: 'I1.0', sym: 'EJ_RET', desc: 'Expulsor retraído (reed)' },
  { addr: 'I1.1', sym: 'EJ_EXT', desc: 'Expulsor extendido (reed)' },
  { addr: 'I1.2', sym: 'D1_RET', desc: 'Desviador 1 retraído (reed)' },
  { addr: 'I1.3', sym: 'D1_EXT', desc: 'Desviador 1 extendido (reed)' },
  { addr: 'I1.4', sym: 'D2_RET', desc: 'Desviador 2 retraído (reed)' },
  { addr: 'I1.5', sym: 'D2_EXT', desc: 'Desviador 2 extendido (reed)' },
  { addr: 'I1.6', sym: 'EXIT', desc: 'Pieza al final de la cinta (sensor de salida)' },
  { addr: 'I1.7', sym: 'ENCODER', desc: 'Pulso del encoder de cinta' },
]);

export const OUTPUTS = Object.freeze([
  { addr: 'Q0.0', sym: 'BELT', desc: 'Motor de la cinta' },
  { addr: 'Q0.1', sym: 'EJECTOR', desc: 'Válvula del expulsor' },
  { addr: 'Q0.2', sym: 'D1_EXTEND', desc: 'Desviador 1 extender' },
  { addr: 'Q0.3', sym: 'D1_RETRACT', desc: 'Desviador 1 retraer' },
  { addr: 'Q0.4', sym: 'D2_EXTEND', desc: 'Desviador 2 extender' },
  { addr: 'Q0.5', sym: 'D2_RETRACT', desc: 'Desviador 2 retraer' },
  { addr: 'Q0.6', sym: 'LAMP_RUN', desc: 'Lámpara verde: en marcha' },
  { addr: 'Q0.7', sym: 'LAMP_FAULT', desc: 'Lámpara roja: falla / emergencia' },
  { addr: 'Q1.0', sym: 'LAMP_FULL', desc: 'Lámpara ámbar: rampa llena' },
]);

export const ADDR = Object.freeze(
  Object.fromEntries([...INPUTS, ...OUTPUTS].map((p) => [p.sym, p.addr])),
);
