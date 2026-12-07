/** The dates of a security paying interest at maturity (PRICEMAT, YIELDMAT). */
export interface MaturityDates {
  issue: number;
  settlement: number;
  maturity: number;
}

/** Whether the security was issued before settlement and settles before maturity, as Excel asks; else #NUM!. */
export const maturityDatesHold = ({ issue, settlement, maturity }: MaturityDates): boolean => issue < settlement && settlement < maturity;
