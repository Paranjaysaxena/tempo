/* Writes sheet-template.json, the template every person's Tempo sheet is made from.
   Run: node tools/make-template.js */
const fs = require('fs'), path = require('path');
const plum = {red:.165,green:.086,blue:.126}, white = {red:1,green:1,blue:1}, grey = {red:.6,green:.6,blue:.6};
// title, rows, columns. The position in this list is the tab's sheetId, which store.js uses to delete rows.
const TABS = [['Summary',60,14],['Projects',500,10],['Tasks',10000,16],['Focus log',40000,11],['Milestones',1000,6],['Settings',30,3],['Rewards',5000,7]];
const r = [], rng = (s,r0,r1,c0,c1) => ({sheetId:s,startRowIndex:r0,...(r1!=null?{endRowIndex:r1}:{}),...(c0!=null?{startColumnIndex:c0,endColumnIndex:c1}:{})});
const fmt = (range,f) => r.push({repeatCell:{range,cell:{userEnteredFormat:f},fields:Object.keys(f).map(k => 'userEnteredFormat.'+k).join(',')}});
const widths = (s,list) => list.forEach((px,i) => r.push({updateDimensionProperties:{range:{sheetId:s,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize:px},fields:'pixelSize'}}));
const pick = (range,list) => r.push({setDataValidation:{range,rule:{condition:{type:'ONE_OF_LIST',values:list.map(v => ({userEnteredValue:v}))},showCustomUi:true,strict:false}}});
const pickFrom = (range,from) => r.push({setDataValidation:{range,rule:{condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:from}]},showCustomUi:true,strict:false}}});

r.push({updateSpreadsheetProperties:{properties:{locale:'en_US'},fields:'locale'}});
TABS.forEach(([title,rows,cols],i) => r.push(i ? {addSheet:{properties:{sheetId:i,title,index:i,gridProperties:{rowCount:rows,columnCount:cols,frozenRowCount:1}}}} : {updateSheetProperties:{properties:{sheetId:0,title,gridProperties:{rowCount:rows,columnCount:cols}},fields:'title,gridProperties.rowCount,gridProperties.columnCount'}}));
const head = {backgroundColor:plum,textFormat:{bold:true,foregroundColor:white}};
for (let s=1;s<6;s++) fmt(rng(s,0,1),head);
fmt(rng(0,0,1,0,1),{textFormat:{bold:true,fontSize:16}}); fmt(rng(0,2,3,0,3),head); fmt(rng(0,12,13,0,4),head);
const date = {numberFormat:{type:'DATE',pattern:'yyyy-mm-dd'},horizontalAlignment:'LEFT'}, time = {numberFormat:{type:'TIME',pattern:'HH:mm'},horizontalAlignment:'LEFT'};
for (const [s,c] of [[1,2],[2,3],[2,9],[2,11],[2,12],[3,0],[4,2]]) fmt(rng(s,1,null,c,c+1),date);
fmt(rng(0,13,27,0,1),date); fmt(rng(2,1,null,4,5),time); fmt(rng(3,1,null,1,2),time); fmt(rng(5,1,null,1,2),{horizontalAlignment:'LEFT'});
const app = {textFormat:{foregroundColor:grey},wrapStrategy:'CLIP'};
fmt(rng(1,1,null,5,7),app); fmt(rng(2,1,null,13,15),app); fmt(rng(3,1,null,7,11),app); fmt(rng(4,1,null,4,6),app);
pick(rng(1,1,null,1,2),['Active','On hold','Done']); pick(rng(2,1,null,1,2),['To do','Doing','Done']); pick(rng(2,1,null,5,6),['High','Medium','Low']);
pick(rng(2,1,null,10,11),['Daily','Weekdays','Weekly','Monthly']); pick(rng(4,1,null,3,4),['Yes','No']);
pickFrom(rng(2,1,null,2,3),'=Projects!$A$2:$A'); pickFrom(rng(4,1,null,1,2),'=Projects!$A$2:$A');
r.push({addConditionalFormatRule:{index:0,rule:{ranges:[rng(2,1,null,0,16)],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=$B2="Done"'}]},format:{textFormat:{strikethrough:true,foregroundColor:grey}}}}}});
widths(0,[230,130,130,110]); widths(1,[220,90,110,90,320,70,70,100,100,120]); widths(2,[340,80,180,110,70,80,90,140,280,110,90,110,110,70,70,120]);
widths(3,[110,70,80,300,180,120,280,70,70,70,70]); widths(4,[300,180,110,70,70,70]); widths(5,[220,110,420]);
r.push({addChart:{chart:{spec:{title:'Focus minutes per day',basicChart:{chartType:'COLUMN',legendPosition:'NO_LEGEND',headerCount:1,domains:[{domain:{sourceRange:{sources:[rng(0,12,27,0,1)]}}}],series:[{series:{sourceRange:{sources:[rng(0,12,27,1,2)]}},targetAxis:'LEFT_AXIS'}]}},position:{overlayPosition:{anchorCell:{sheetId:0,rowIndex:2,columnIndex:5},widthPixels:620,heightPixels:300}}}}});

/* Version 2 added the Rewards tab. Sheets made before it get only the part between here and the next mark */
const v2from = r.length, S6 = 6;
fmt(rng(S6,1,null,3,4),date); fmt(rng(S6,1,null,4,7),app); fmt(rng(S6,0,1),head); pick(rng(S6,1,null,2,3),['Reward','Claimed','Earned','Challenge','Badge']);
widths(S6,[320,80,110,110,70,70,120]);
const v2requests = [r.find(x => x.addSheet?.properties.sheetId===S6),...r.slice(v2from)];
const START = [['A slow coffee or chai',60],['One episode of a show',150],['An hour of gaming or reading',250],['Order a favourite meal',500],['An evening off, no guilt',800],['Buy something small you’ve wanted',2000],['A day trip',5000]];
const v2values = [
  {range:'Rewards!A1:G1',values:[['Reward','Beats','Type','Date','Reward id','App data',`={"Focus minutes, all time";SUM('Focus log'!C2:C)}`]]},
  {range:`Rewards!A2:F${START.length+1}`,values:START.map(([n,b],i) => ["'"+n,b,'Reward','',"'start-"+(i+1),"'{}"])}
];
/* end of version 2 */

const days = Array.from({length:14},(_,i) => { const n = i+14; return [`=TODAY()-${13-i}`,`=SUMIF('Focus log'!A:A,A${n},'Focus log'!C:C)`,`=COUNTIFS('Focus log'!A:A,A${n},'Focus log'!F:F,"Completed")`,`=COUNTIF(Tasks!L:L,A${n})`]; });
const values = [
  {range:'Summary!A1:C10',values:[['Tempo summary','',''],['Worked out from the other tabs. Nothing here needs editing.','',''],['','Now',''],
    ['Open tasks','=COUNTIFS(Tasks!A2:A,"<>",Tasks!B2:B,"<>Done")',''],
    ['Due today','=COUNTIFS(Tasks!D2:D,TODAY(),Tasks!B2:B,"<>Done")',''],
    ['Overdue','=COUNTIFS(Tasks!D2:D,"<"&TODAY(),Tasks!D2:D,">0",Tasks!B2:B,"<>Done")',''],
    ['Active projects','=COUNTIF(Projects!B2:B,"Active")',''],
    ['Tasks done, last 7 days','=COUNTIFS(Tasks!L2:L,">"&TODAY()-7,Tasks!L2:L,"<="&TODAY())',''],
    ['Focus minutes, last 7 days',`=SUMIFS('Focus log'!C2:C,'Focus log'!A2:A,">"&TODAY()-7,'Focus log'!A2:A,"<="&TODAY())`,''],
    ['Focus minutes, all time',`=SUM('Focus log'!C2:C)`,'']]},
  {range:'Summary!A13:D27',values:[['Last 14 days','Focus minutes','Full sessions','Tasks done'],...days]},
  {range:'Projects!A1:J1',values:[['Project','Status','Deadline','Colour','Goal','Project id','App data',
    '={"Open tasks";ARRAYFORMULA(IF(A2:A="","",COUNTIFS(Tasks!C2:C,A2:A,Tasks!B2:B,"<>Done")))}',
    '={"Done tasks";ARRAYFORMULA(IF(A2:A="","",COUNTIFS(Tasks!C2:C,A2:A,Tasks!B2:B,"Done")))}',
    `={"Focus minutes";ARRAYFORMULA(IF(A2:A="","",SUMIF('Focus log'!J2:J,F2:F,'Focus log'!C2:C)))}`]]},
  {range:'Tasks!A1:P1',values:[['Task','Status','Project','Due','Time','Priority','Sessions planned','Tags','Notes','Planned for','Repeats','Done on','Added','Task id','App data',
    `={"Focus minutes";ARRAYFORMULA(IF(A2:A="","",SUMIF('Focus log'!I2:I,N2:N,'Focus log'!C2:C)))}`]]},
  {range:"'Focus log'!A1:K1",values:[['Date','Start','Minutes','Task','Project','Result','Distractions','Session id','Task id','Project id','App data']]},
  {range:'Milestones!A1:F1',values:[['Milestone','Project','Date','Done','Milestone id','App data']]},
  {range:'Settings!A1:C1',values:[['Setting','Value','What it does']]},
  ...v2values
];
fs.writeFileSync(path.join(__dirname,'../sheet-template.json'),JSON.stringify({version:2,title:'Tempo',requests:r,values,upgrades:{2:{tab:'Rewards',requests:v2requests,values:v2values}}}).replace(/\},\{"(updateS|addSheet|repeatCell|updateDim|setData|addC|range)/g,'},\n{"$1')+'\n');
