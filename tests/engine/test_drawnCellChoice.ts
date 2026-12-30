// The drawn choices a catcher beside ':' may be read ahead of: each always answers one of its written cells (#978).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { choosesDrawnCell } from "../../src/engine/drawnCellChoice.ts";

describe("choosesDrawnCell", () => {
  it("admits IF, IFS, CHOOSE and SWITCH that always answer one of their written cells", () => {
    [
      "IF(RAND()<0.5,A3,A4)",
      "if( RAND() >= 0.5 , $A$3 , B4 )",
      "IF(0.5>RAND(),A3,A4)",
      "IF(RANDBETWEEN(1,6)>3,A3,A4)",
      "IFS(RAND()<0.5,A3,TRUE,A4)",
      "IFS(RAND()<0.3,A1,RAND()<0.6,A2,TRUE,A3)",
      "CHOOSE(RANDBETWEEN(1,2),A3,A4)",
      "CHOOSE(RANDBETWEEN(2,3),A1,A3,A4)",
      "SWITCH(RANDBETWEEN(1,2),1,A3,A4)",
      "SWITCH(RAND()<0.5,TRUE,A3,FALSE,A4,A1)",
      "(IF(RAND()<0.5,XFD1048576,A1))",
    ].forEach((call) => assert.equal(choosesDrawnCell(call), true, call));
  });

  it("refuses a choice that may answer no cell, fail, or answer something other than a cell", () => {
    [
      "IF(RAND()>0.5,A3)",
      "IFS(RAND()>0.5,A3)",
      "IFS(RAND()<0.5,A3,RAND()<0.5,A4)",
      "SWITCH(RAND()>0.5,TRUE,A3)",
      "SWITCH(RANDBETWEEN(1,2),A1,A3,A4)",
      "CHOOSE(RAND()*3,A3,A4)",
      "CHOOSE(RANDBETWEEN(1,3),A3,A4)",
      "CHOOSE(RANDBETWEEN(0,1),A3,A4)",
      "CHOOSE(RANDBETWEEN(2,1),A3,A4)",
      "IF(1/(RAND()>0.5),A3,A4)",
      "IF(RAND()<A1,A3,A4)",
      "IF(RAND()<.5,A3,A4)",
      "IF(A1>0,A3,A4)",
      "IF(RAND()<0.5,A3,5)",
      "IF(RAND()<0.5,A3,A4:A5)",
      "IF(RAND()<0.5,S!A3,A4)",
      "IF(RAND()<0.5,A0,A4)",
      "IF(RAND()<0.5,A3,A1048577)",
      "IF(RAND()<0.5,A3,XFE1)",
      "IF(RAND()<0.5,A3,A4,A5)",
      "LET(r,RAND(),IF(r<0.5,A3,A4))",
      "IFERROR(RAND(),A1)",
      "IF(RAND()<0.5,A3,A4)+1",
      "",
    ].forEach((call) => assert.equal(choosesDrawnCell(call), false, call));
  });
});
