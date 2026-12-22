# feat: OUTLIERS "mad" and "hampel", ANOMALY.SCORE (#396)

## Goal

Outlier detection that is not itself pulled by the outliers: OUTLIERS gains the modified z-score and the Hampel filter, and ANOMALY.SCORE scores the rows of a table by local outlier factor or Mahalanobis distance.

## Design

- `robust-outliers-math.ts`: modified z-score 0.6745·(x − median)/MAD flagged beyond 3.5 (Iglewicz and Hoaglin); pracma's hampel, the window of k either side, 1.4826 window MADs, edges never flagged. MAD 0 is #DIV/0! for "mad", as "zscore" answers equal values.
- `outliers.ts`: the method word list grows; a fourth argument k is read only for "hampel" (#VALUE! beside another method); each method keeps its own default threshold.
- `lof-math.ts`: scikit-learn's LocalOutlierFactor over a square distance table: k capped at the rows less one, reachability distances, densities with scikit-learn's 1e-10 allowance, the factor as the mean density ratio; ties to the earlier row.
- `anomaly.ts`: ANOMALY.SCORE(data, method, [k]) over complete rows like DBSCAN, "mahalanobis" reusing MAHALANOBIS(data, data).

## Verification

- `tests/tools/generate_anomaly_reference.py`: scikit-learn 1.10.0 for LOF, scipy for Mahalanobis, the modified z-score and pracma's hampel written out (R is not installed); fixture → `test_anomalyReference.ts`.
- `test_anomaly.ts`: worked examples (a density ratio of 8, edges of the Hampel window), refusals and argument order; `test_outliers.ts` keeps its unknown-method case with another word.
