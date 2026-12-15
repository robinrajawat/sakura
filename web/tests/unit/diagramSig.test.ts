import { describe, it, expect } from 'vitest';
import { diagramXmlSig } from '../../src/utils/diagramSig';

describe('diagramXmlSig', () => {
  it('is the same for the same drawing and differs when it changes', () => {
    expect(diagramXmlSig('<mxfile/>')).toBe(diagramXmlSig('<mxfile/>'));
    expect(diagramXmlSig('<mxfile/>')).not.toBe(diagramXmlSig('<mxfile />'));
    expect(diagramXmlSig('')).toBe('0:' + (5381).toString(36));
    expect(diagramXmlSig(null)).toBe(diagramXmlSig(''));
  });
  it('starts with the length', () => {
    expect(diagramXmlSig('abc').startsWith('3:')).toBe(true);
  });
});
