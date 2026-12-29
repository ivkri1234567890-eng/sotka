const a=require('node:assert/strict'), F=require('./format.js');const rows=[
['Кегль 14,5 пт, межстрочный интервал 1,15',14.5,1.15],
['Размер шрифта 12.5 pt. Line spacing 1.15.',12.5,1.15],
['Шрифт Times New Roman 14 пт. Межстрочный интервал 1,5.',14,1.5],
['Кегль 14. Интервал одинарный.',14,1],
['12.5 pt, double-spaced',12.5,2],
['Кегль 14,75 пт. Line spacing 1.25.',undefined,undefined],
['Шрифт 14 мм. Поля 20 мм. Line spacing 1.25',undefined,undefined],
['Кегль 7,5 пт. Интервал 2.',undefined,2],
['Кегль 20 пт; line spacing 1.0',20,1],
['Кегль 12,0 пт, интервал 1,0.',12,1],
['Кегль 14,5. Интервал 1.15.',14.5,1.15],
['Кегль 12 пт. Двойной межстрочный интервал.',12,2]
];for(const [input,size,spacing] of rows){let x=F.parseRequirements(input).found;a.equal(x.size,size, input+' size');a.equal(x.spacing,spacing,input+' spacing');}console.log('PASS '+rows.length+' parser checks')