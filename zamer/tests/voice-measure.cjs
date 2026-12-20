const assert=require('node:assert/strict');
const {parse}=require('../voice-measure.js');
for(const [input,want] of [
 ['два метра девятьсот шестьдесят миллиметров',2960],
 ['две тысячи девятьсот шестьдесят',2960],['2 960 мм',2960],['2960',2960],
 ['2,96 м',2960],['2 метра 96 см',2960],['2 метра и 960 миллиметров',2960],
 ['восемьсот девяносто',890],['75 см',750],['0,8 м',800],
 ['два девяносто шесть',null],['2,96',null],['два размера: 240 и 250',null],
 ['от минус двадцати',null],['2 м 116 см',null],['0 мм',null],['2 метра 9 метров',null]
])assert.equal(parse(input),want,input);
console.log('PASS 16: Russian measurement dictation parser');
