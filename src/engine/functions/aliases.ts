/**
 * The names current Excel writes for functions this engine already has. A model
 * writing `PERCENTILE.INC` means exactly `PERCENTILE`, so each alias is the same
 * definition under a second name.
 */

import { functionRegistry } from "../registry";

const ALIASES: Readonly<Record<string, string>> = {
  "PERCENTILE.INC": "PERCENTILE",
  "QUARTILE.INC": "QUARTILE",
  "STDEV.S": "STDEV",
  "STDEV.P": "STDEVP",
  "VAR.S": "VAR",
  "VAR.P": "VARP",
  "RANK.EQ": "RANK",
  TTEST: "T.TEST",
  PERCENTRANK: "PERCENTRANK.INC",
  CHIDIST: "CHISQ.DIST.RT",
  CHIINV: "CHISQ.INV.RT",
  FDIST: "F.DIST.RT",
  FINV: "F.INV.RT",
  BINOMDIST: "BINOM.DIST",
  CRITBINOM: "BINOM.INV",
  POISSON: "POISSON.DIST",
  EXPONDIST: "EXPON.DIST",
  GAMMADIST: "GAMMA.DIST",
  GAMMAINV: "GAMMA.INV",
  "GAMMALN.PRECISE": "GAMMALN",
  BETAINV: "BETA.INV",
  LOGINV: "LOGNORM.INV",
  WEIBULL: "WEIBULL.DIST",
  FTEST: "F.TEST",
  ZTEST: "Z.TEST",
  CHITEST: "CHISQ.TEST",
  "MODE.SNGL": "MODE",
  FORECAST: "FORECAST.LINEAR",
  PEARSON: "CORREL",
  NORMDIST: "NORM.DIST",
  NORMINV: "NORM.INV",
  NORMSINV: "NORM.S.INV",
  TINV: "T.INV.2T",
  CONFIDENCE: "CONFIDENCE.NORM",
  COVAR: "COVARIANCE.P",
  USDOLLAR: "DOLLAR",
  "ECMA.CEILING": "CEILING",
};

Object.entries(ALIASES).forEach(([alias, name]) => {
  const definition = functionRegistry.get(name);
  if (!definition) throw new Error(`alias ${alias} names ${name}, which is not registered`);
  functionRegistry.register({ ...definition, name: alias, description: `Same as ${name}`, examples: [] });
});
