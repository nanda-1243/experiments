// Plain-language definitions used by the ⓘ tips, the Help center and the manual.

export interface Term {
  id: string;
  term: string;
  short: string;
  long?: string;
}

export const GLOSSARY: Term[] = [
  { id: 'aoi', term: 'Area (area of interest)', short: 'The place you are asking about: a pin with a radius, a box or a polygon you draw.', long: 'Every search is "which satellites could capture this area, and when". A radius of 0 km means a single point.' },
  { id: 'pass', term: 'Pass', short: 'One opportunity: a time window during which a satellite could capture at least part of your area.', long: 'A satellite in low orbit circles the Earth about every 90–100 minutes, so the same satellite can have several passes per day over one place.' },
  { id: 'tca', term: 'Closest approach (TCA)', short: 'The moment in a pass when the satellite is closest to your area; the map shows this moment when you click a pass.' },
  { id: 'window', term: 'Search window', short: 'The time span searched. By default it is the visible part of the bottom timeline; From / To override it (also for the past).' },
  { id: 'playhead', term: 'Playhead', short: 'The cyan line on the timeline: the moment the map is showing. Drag it, or press ▶ to play time forward.' },
  { id: 'gsd', term: 'GSD (resolution)', short: 'Ground sample distance: the size of one image pixel on the ground. 0.5 m means a car is about 8 × 4 pixels. Smaller is sharper.', long: 'The "best" GSD is for looking straight down. Looking sideways (off-nadir) makes it coarser; that is the effective GSD.' },
  { id: 'gsd_eff', term: 'Effective GSD', short: 'Expected resolution for this pass, including the longer distance and slant when the satellite looks sideways.' },
  { id: 'swath', term: 'Swath', short: 'Width of the strip the sensor images in one go, in km.' },
  { id: 'for', term: 'Field of regard', short: 'How far sideways a satellite can point its camera. A wide field of regard means it can reach your area from passes far away.', long: 'On the map this is the wide pale band along the ground track; the narrower strip is the fixed swath when looking straight down.' },
  { id: 'off_nadir', term: 'Off-nadir angle', short: 'How far from straight down the sensor must look to see your area. 0° = straight down (best quality); 30°+ = oblique.' },
  { id: 'elevation', term: 'Elevation', short: 'How high the satellite appears above the horizon, seen from your area. 90° = directly overhead.' },
  { id: 'azimuth', term: 'Azimuth', short: 'Compass direction of the satellite seen from your area (0° = north, 90° = east).' },
  { id: 'daylight', term: 'Daylight / sun elevation', short: 'Optical cameras need sunlight. Sun elevation is how high the sun is at your area; below 0° it is night.' },
  { id: 'sar', term: 'Radar (SAR)', short: 'Synthetic aperture radar: makes images with microwaves, so it works at night and through clouds. Looks sideways.' },
  { id: 'incidence', term: 'Incidence angle', short: 'For radar: the angle between the radar beam and straight down at your area. Typical useful range 20–45°.' },
  { id: 'look', term: 'Look side', short: 'For radar: whether the satellite looks left or right of its direction of travel.' },
  { id: 'direction', term: 'Ascending / descending', short: 'Whether the satellite is moving north (ascending) or south (descending) during the pass. Many sun-synchronous satellites image in daylight on descending passes.' },
  { id: 'coverage', term: 'Area coverage', short: 'Share of your area that the satellite could reach during the pass.' },
  { id: 'lst', term: 'Local solar time', short: 'Time of day at your area based on the sun (12:00 = sun highest), not the clock time zone.' },
  { id: 'optical', term: 'Optical (VHR)', short: 'Ordinary cameras, like a photo. VHR = very high resolution (about 1 m or better).' },
  { id: 'multispectral', term: 'Multispectral', short: 'Cameras that record several colour bands (incl. infrared), used for vegetation, water, land use.' },
  { id: 'hyperspectral', term: 'Hyperspectral', short: 'Hundreds of narrow colour bands: identifies materials, minerals, gases.' },
  { id: 'thermal', term: 'Thermal infrared', short: 'Measures heat: fires, industrial activity, urban heat.' },
  { id: 'recon', term: 'Recon (unattributed)', short: 'Military or intelligence satellites whose payload is not public; geometry is estimated. Off by default.' },
  { id: 'rf', term: 'RF / AIS / ELINT', short: 'Satellites that listen for radio signals (ship transponders, radars, phones) instead of taking pictures.' },
  { id: 'estimated', term: 'Estimated specs', short: 'No public data sheet: the app assumes a typical 30° field of regard. Treat these results as indicative.' },
  { id: 'confidence', term: 'Confidence', short: 'How reliable the sensor numbers are: high = published by the operator, medium = secondary sources, low = open-source estimate.' },
  { id: 'freshness', term: 'Freshness map', short: 'Coloured hexagons showing, everywhere, how long ago any matching satellite could last have captured that spot ("Since last"), or how long until the next chance ("Until next").' },
  { id: 'tle', term: 'Orbit data (TLE / element set)', short: 'The published orbit description of a satellite. The app downloads fresh sets from CelesTrak every few hours and older ones from Space-Track for past dates.' },
  { id: 'element_age', term: 'Element age', short: 'How old the orbit data used for a pass is. Older than a few days means the timing may be off by minutes.' },
  { id: 'norad', term: 'NORAD number', short: 'The catalogue number every tracked object has (e.g. 25544 is the ISS).' },
  { id: 'regime', term: 'Orbit regime', short: 'LEO: low Earth orbit (~200–2,000 km, most imaging satellites). MEO: navigation (~20,000 km). GEO: geostationary (35,786 km, stays over one spot). HEO: highly elliptical.' },
  { id: 'space', term: 'Satellites layer', short: 'Every catalogued satellite as a dot at the playhead, coloured by mission. Hover for its name; click to select it.' },
  { id: 'altscale', term: 'Altitude scale (Alt×)', short: 'Shrinks satellite heights in 3D and globe views so high orbits fit on screen. 1 = true scale.' },
];

export const TERM: Record<string, Term> = Object.fromEntries(GLOSSARY.map((t) => [t.id, t]));
