// The ways a LAMBDA meets a producer's elements (blankElementTextCases.ts): a reader written inside the
// LAMBDA (`MAP(p,LAMBDA(v,LEN(v)))`, `LAMBDA(v,LEN(v))(p)`), or a reader over what the LAMBDA answers
// (`LEN(MAP(p,LAMBDA(v,v)))`). Either way each answer must be the reader's answer over the reference the
// element stands for, as for a range's own cells.

import { ELEMENT_READERS, type Producer, type ReadingPair } from "./blankElementTextCases.ts";

type Reader = (x: string) => string;

/** A LAMBDA form over a producer `call` of `count` elements, with `reader` placed inside or around it. */
type LambdaForm = (call: string, reader: Reader, count: number) => string;

const INNER_FORMS: readonly LambdaForm[] = [
  (call, reader) => `MAP(${call},LAMBDA(v,${reader("v")}))`,
  (call, reader) => `LAMBDA(v,${reader("v")})(${call})`,
  (call, reader) => `LET(f,LAMBDA(v,${reader("v")}),f(${call}))`,
  (call, reader) => `BYROW(${call},LAMBDA(v,${reader("v")}))`,
  (call, reader) => `MAP(${call},LAMBDA(v,LAMBDA(w,${reader("w")})(v)))`,
];

const OUTER_FORMS: readonly LambdaForm[] = [
  (call, reader) => reader(`MAP(${call},LAMBDA(v,v))`),
  (call, reader) => reader(`SCAN(,${call},LAMBDA(a,v,v))`),
  (call, reader, count) => reader(`MAKEARRAY(${count},1,LAMBDA(i,j,INDEX(${call},i)))`),
  (call, reader) => reader(`MAP(${call},LAMBDA(v,IF(TRUE,v)))`),
  (call, reader) => reader(`LAMBDA(v,v)(${call})`),
];

export const LAMBDA_FORMS: readonly LambdaForm[] = [...INNER_FORMS, ...OUTER_FORMS];

/** Each element reader through `form` over the producer, beside the reader over each element it stands for. */
export const lambdaPairs = ({ call, elements }: Producer, form: LambdaForm): ReadingPair[] =>
  ELEMENT_READERS.map((reader) => ({
    viaProducer: `=${form(call, reader, elements.length)}`,
    spill: elements.length,
    viaElements: elements.map((element) => `=${reader(element)}`),
  }));

/** REDUCE joining each element's reading, beside the same join written over the elements. */
export const reducePairs = ({ call, elements }: Producer): ReadingPair[] =>
  ELEMENT_READERS.map((reader) => ({
    viaProducer: `=REDUCE("",${call},LAMBDA(a,v,a&(${reader("v")})&"|"))`,
    spill: 1,
    viaElements: [`=""${elements.map((element) => `&(${reader(element)})&"|"`).join("")}`],
  }));
