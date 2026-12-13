/**
 * GEODIST, POLYGON.AREA, POLYGON.CENTROID, POINT.IN.POLYGON, CONVEXHULL and NEAREST: not Excel or Sheets
 * functions; geographiclib's ellipsoidal distance and scikit-learn's haversine, shapely's polygon area,
 * centroid and containment, scipy's convex hull and nearest-neighbour query. The rules live in
 * geometry-table-math.ts, plane-geometry-math.ts, geodesic-inverse-math.ts and nearest-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { completeRows, type CompleteRows } from "./completeRows";
import type { Point } from "./delaunay-math";
import { containmentColumn, DISTANCE_UNITS, EARTH_MODELS, geoDistance, hullTable, NEAREST_METRICS, nearestTable, polygonOf } from "./geometry-table-math";
import { polygonArea, polygonCentroid } from "./plane-geometry-math";
import { allRead, booleanArg, cellGrid, numberArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const COORDINATE_PLACES = [0, 1, 2, 3];
const UNIT_AT = 4;
const MODEL_AT = 5;

const tableAt = (args: string[], context: FunctionContext, at: number): Read<CompleteRows> => completeRows(cellGrid(args, context, at));

function polygonArg(args: string[], context: FunctionContext): Read<Point[]> {
  const table = tableAt(args, context, 0);
  return isSpreadsheetErrorValue(table) ? table : polygonOf(table);
}

// GEODIST(lat1, lon1, lat2, lon2, [unit], [model])
const geoDistHandler: FunctionHandler = (args, context) => {
  const coordinates = allRead(COORDINATE_PLACES.map((at) => numberArg(args, context, at)));
  if (isSpreadsheetErrorValue(coordinates)) return coordinates;
  const unit = wordArg(args, context, UNIT_AT, DISTANCE_UNITS, "km");
  if (isSpreadsheetErrorValue(unit)) return unit;
  const model = wordArg(args, context, MODEL_AT, EARTH_MODELS, "wgs84");
  if (isSpreadsheetErrorValue(model)) return model;
  const [lat1 = 0, lon1 = 0, lat2 = 0, lon2 = 0] = coordinates;
  return geoDistance([lat1, lon1], [lat2, lon2], unit, model);
};

// POLYGON.AREA(polygon)
const areaHandler: FunctionHandler = (args, context) => {
  const polygon = polygonArg(args, context);
  return isSpreadsheetErrorValue(polygon) ? polygon : polygonArea(polygon);
};

// POLYGON.CENTROID(polygon)
const centroidHandler: FunctionHandler = (args, context) => {
  const polygon = polygonArg(args, context);
  if (isSpreadsheetErrorValue(polygon)) return polygon;
  const centroid = polygonCentroid(polygon);
  return centroid === null ? DIV_ZERO_ERROR : [[centroid[0], centroid[1]]];
};

// POINT.IN.POLYGON(polygon, points, [boundary])
const containsHandler: FunctionHandler = (args, context) => {
  const polygon = polygonArg(args, context);
  if (isSpreadsheetErrorValue(polygon)) return polygon;
  const points = tableAt(args, context, 1);
  if (isSpreadsheetErrorValue(points)) return points;
  const boundary = booleanArg(args, context, 2);
  return isSpreadsheetErrorValue(boundary) ? boundary : containmentColumn(polygon, points, boundary);
};

// CONVEXHULL(points)
const hullHandler: FunctionHandler = (args, context) => {
  const points = tableAt(args, context, 0);
  return isSpreadsheetErrorValue(points) ? points : hullTable(points);
};

// NEAREST(points, queries, [k], [metric])
const nearestHandler: FunctionHandler = (args, context) => {
  const points = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(points)) return points;
  const queries = tableAt(args, context, 1);
  if (isSpreadsheetErrorValue(queries)) return queries;
  const k = optionalNumberArg(args, context, 2, 1);
  if (isSpreadsheetErrorValue(k)) return k;
  const metric = wordArg(args, context, 3, NEAREST_METRICS, "euclidean");
  return isSpreadsheetErrorValue(metric) ? metric : nearestTable(points, queries, Math.trunc(k), metric);
};

const POLYGON_NOTE =
  "a polygon of rows of x and y (at least three, the last joined back to the first; a row that is not two numbers #VALUE!, fewer than three #NUM!)";

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "GEODIST",
    handler: geoDistHandler,
    minArgs: 4,
    maxArgs: 6,
    description:
      'Distance between two points given as latitude and longitude in degrees: model "wgs84" (the default, the shortest path on the WGS84 ellipsoid by Karney\'s method, as geographiclib) or "sphere" (the haversine great circle on a sphere of radius 6371.0088 km, as scikit-learn); unit "km" (the default), "m", "mi" or "nmi"; a latitude outside [-90, 90] is #NUM! (not an Excel function)',
    examples: ['GEODIST(B2, C2, F2, G2, "km")', 'GEODIST(35.68, 139.77, 40.71, -74.01, "mi", "sphere")'],
  },
  {
    name: "POLYGON.AREA",
    handler: areaHandler,
    minArgs: 1,
    maxArgs: 1,
    description: `Area of ${POLYGON_NOTE}, by the shoelace formula as shapely's Polygon.area; a polygon that crosses itself has its signed parts added (not an Excel function)`,
    examples: ["POLYGON.AREA(A2:B9)"],
  },
  {
    name: "POLYGON.CENTROID",
    handler: centroidHandler,
    minArgs: 1,
    maxArgs: 1,
    description: `Centroid of ${POLYGON_NOTE}, spilled as x and y as shapely's Polygon.centroid; a polygon of no area is #DIV/0! (not an Excel function)`,
    examples: ["POLYGON.CENTROID(A2:B9)"],
  },
  {
    name: "POINT.IN.POLYGON",
    handler: containsHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `Whether each row of x and y in points lies inside ${POLYGON_NOTE}, by the even-odd rule; a point on an edge is FALSE as shapely's contains, or TRUE when boundary is TRUE as shapely's covers; a points row that is not two numbers answers blank (not an Excel function)`,
    examples: ["POINT.IN.POLYGON(A2:B9, D2:E100)", "POINT.IN.POLYGON(A2:B9, D2:E100, TRUE)"],
  },
  {
    name: "CONVEXHULL",
    handler: hullHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "Convex hull of rows of x and y, spilled as its corner points counter-clockwise from the lowest x (then y), as scipy's ConvexHull; points on an edge are left out, rows that are not two numbers are skipped, and points that span no area are #NUM! (not an Excel function)",
    examples: ["CONVEXHULL(A2:B200)"],
  },
  {
    name: "NEAREST",
    handler: nearestHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'For each row of queries, the k (default 1) nearest rows of points: their row numbers in points, nearest first, then their distances, as scipy\'s KDTree.query with ties to the lower row; metric "euclidean" (the default, any number of columns) or "haversine" (latitude and longitude in degrees, in km on a sphere of radius 6371.0088 km); k outside [1, the points] is #NUM!, and so is a points-by-queries count past the cells a sheet holds (not an Excel function)',
    examples: ["NEAREST(B2:C1000, F2:G50, 1)", 'NEAREST(B2:C1000, F2:G50, 3, "haversine")'],
  },
];

// The functions answering a table spill; GEODIST and POLYGON.AREA answer one number.
const SPILLING = new Set(["POLYGON.CENTROID", "POINT.IN.POLYGON", "CONVEXHULL", "NEAREST"]);

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical", spills: SPILLING.has(definition.name) }));
