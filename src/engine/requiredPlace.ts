// Dropping a last argument written empty stands for leaving an optional argument out. A place that
// cannot be left out keeps it, so the function reads it as it reads an empty argument anywhere else:
// one among the required ones (`=POWER(2,)` is 1), or one completing a group of places that come
// together (the criterion of `=COUNTIFS(A1:A3,1,B1:B3,)`).

/** Whether the last of `count` places is required by a function requiring `minArgs` and taking the
 *  places beyond them in groups of `groupSize`. */
export const isLastPlaceRequired = (count: number, minArgs: number, groupSize = 1): boolean => {
  const withoutLast = count - 1;
  return withoutLast < minArgs || (withoutLast - minArgs) % groupSize !== 0;
};

/** The group size of places that come in pairs: a criteria range and its criterion, a value and its weight. */
export const PAIRED_PLACES = 2;
