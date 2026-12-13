// Public, verified corrections to legacy track-profile facts.
// Keep raw imported D1 observations immutable; apply official precedence to
// read models until a separate, provenance-preserving private reconciliation.
// Only public track geometry is listed here, never private racing payloads.
export const OFFICIAL_CORRECTIONS=Object.freeze({
  'hagmyren':Object.freeze({home_stretch_m:170,source_url:'https://www.travsport.se/vara-travbanor/norra-sverige/hagmyren'}),
  'umåker':Object.freeze({home_stretch_m:190,source_url:'https://www.travsport.se/vara-travbanor/norra-sverige/umaker'}),
  'örebro':Object.freeze({home_stretch_m:178,source_url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/orebro'}),
  'romme':Object.freeze({angled_mobile_wing:0,source_url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/romme'}),
  'rättvik':Object.freeze({angled_mobile_wing:0,source_url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/rattvik'}),
  'tingsryd':Object.freeze({home_stretch_m:285,angled_mobile_wing:1,source_url:'https://www.travsport.se/vara-travbanor/sodra-sverige/tingsryd'})
});

export function getOfficialTrackCorrection(track){
  if(!track||String(track.country_code??track.countryCode??'').toUpperCase()!=='SE')return null;
  const name=String(track.canonical_name??track.name??'').trim().toLocaleLowerCase('sv-SE')
    .replace(/(?:travet|travbana|travbanan)$/,'').trim();
  return OFFICIAL_CORRECTIONS[name]||null;
}

export function correctOfficialTrackBase(track){
  if(!track)return track;
  const correction=getOfficialTrackCorrection(track);
  if(!correction)return track;
  const next={...track};
  for(const key of ['home_stretch_m','angled_mobile_wing']){
    if(Object.hasOwn(correction,key))next[key]=correction[key];
  }
  return next;
}

export function correctOfficialTrackProfile(profile,track){
  const correction=getOfficialTrackCorrection(track);
  if(!correction)return profile;
  const next={...profile};
  if(Object.hasOwn(correction,'home_stretch_m'))next.homeStretchM=correction.home_stretch_m;
  if(Object.hasOwn(correction,'angled_mobile_wing'))next.angledMobileWing=Boolean(correction.angled_mobile_wing);
  next.officialCorrection={
    sourceType:'official_sport',
    sourceUrl:correction.source_url,
    fields:Object.keys(correction).filter(key=>key!=='source_url')
  };
  return next;
}
