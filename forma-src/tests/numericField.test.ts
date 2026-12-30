import { describe, expect, it } from 'vitest';
import { parseNumericField,formatNumericValue } from '../src/ui/numericField';
const dim=(s:string)=>parseNumericField(s,true,300,900,'300–900 мм');
const decimal=(s:string)=>parseNumericField(s,false,0,10,'0–10 мм');
describe('numeric fields – no silent rounding of whole dimensions',()=>{
  it('rejects fractional width with point or comma',()=>{
    for(const s of ['520.5','520,5','520.49','899,9']){
      expect(dim(s).err).toContain('не округляется');expect(dim(s).n).toBeUndefined();
    }
  });
  it('preserves valid whole numbers and exact integral decimal spellings',()=>{
    for(const s of ['520','520.0','520,00','520 мм'])expect(dim(s)).toEqual({n:520});
  });
  it('reports previous range instead of clamping',()=>{expect(dim('299').err).toBe('Допустимо 300–900 мм');expect(dim('901').err).toBeTruthy();});
  it('rejects malformed, empty and overlarge values',()=>{
    for(const s of ['','1.2.3','520x','999999999999999999999'])expect(dim(s).err).toBeTruthy();
  });
  it('fraction-enabled settings accept point/comma without changing existing precision',()=>{
    expect(decimal('0,8')).toEqual({n:0.8});expect(decimal('0.8')).toEqual({n:0.8});expect(decimal('0.456')).toEqual({n:0.46});
  });
  it('displays stored fractional legacy values honestly without altering them',()=>{
    expect(formatNumericValue(520.5)).toBe('520,5');expect(formatNumericValue(520)).toBe('520');
  });
});
