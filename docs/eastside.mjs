import { candidates, eastShard } from './lookup.mjs?v=2';
import { day, localDate, unknown } from './services.mjs';

export const savedKey='seattle-lookup:eastside';
export const locationLabel=item=>[item.area,'WA '+item.zip];
export const addressFile=number=>'/data/eastside/'+eastShard(number);

export function readAddresses(text,number) {
  const end=text.indexOf('\n');
  const built=Number(text.slice(0,end));
  if (end<0 || !Number.isSafeInteger(built) || built<=0) throw Error('Invalid address file');
  return candidates(text.slice(end+1),number).map(item=>item.city==='SEATTLE'?item:
    {...item,built,area:item.label.split(', ')[1]});
}

const countySite='https://kingcounty.gov/en/dept/';
const layer=id=>'https://www.arcgis.com/home/item.html?id='+id;
export const catalog={
  bins:['Garbage & recycling','Who collects my bins?','Hauler directory',countySite+'dnrp/waste-services/garbage-recycling-compost/services/who-collects-my-garbage'],
  power:['Electric utility','Provider and outage map','Power outage guide','https://kingcounty.gov/poweroutages'],
  water:['Water utility','Who supplies my water?','Water service areas',layer('9eea77554b4d43b283fd81059f5a8d9f')],
  sewer:['Sewer service','Who handles wastewater?','Sewer service areas',layer('c03ea3481bb74540a26b132f265ad49a')],
  school:['School district','Which district am I in?','School districts',layer('ff3fd774c20247909813b858b2b85bb5')],
  transit:['Transit stop','Nearest listed stop','Metro rider tools',countySite+'metro/rider-tools'],
  parks:['Nearby park','Closest park center','Park map',layer('cde46d58c5f1458bab4ac0c984540a19')],
  waste:['Transfer station','Where can I drop off waste?','Stations and hours','https://kingcounty.gov/TransferStation'],
  council:['County Council','Which district am I in?','Council members',countySite+'council/governance-leadership/county-council/councilmembers-districts'],
};
export function serviceLinks(id,answer,panel,link) {
  const [,,name,url]=catalog[id];
  panel.append(link('Open '+(answer.source||name)+' ↗',answer.url||url));
}

// Only link to known public sources. No address or coordinates in outbound links.
const utilities={
  'City of Bellevue':'https://bellevuewa.gov/city-government/departments/utilities',
  'City of Kirkland':'https://www.kirklandwa.gov/Government/Departments/Finance-and-Administration/Customer-Accounts/Utility-Billing',
  'City of Redmond':'https://www.redmond.gov/449/Utility-Billing',
  'City of Issaquah':'https://www.issaquahwa.gov/295/Utility-Billing',
  'City of Mercer Island':'https://www.mercerisland.gov/364/Utility-Services',
  'City of Bothell':'https://www.bothellwa.gov/1205/Utility-Billing',
  'City of Duvall':'https://duvallwa.gov/132/Utility-Billing',
  'City of Beaux Arts':'https://www.beauxarts-wa.gov/water-department',
  'City of North Bend':'https://northbendwa.gov/281/Utility-Billing',
  'City of Renton':'https://www.rentonwa.gov/City-Services/Utilities/Utility-Billing-Rates',
  'Soos Creek Water and Sewer District':'https://www.sooscreek.com/',
  'Cedar River Water and Sewer District':'https://www.crwsd.com/',
  'King County Water District 90':'https://www.kcwd90.com/',
  'Union Hill Water Association':'https://www.uhwa.org/',
  'Ames Lake Water Association':'https://ameslkwater.org/',
  'City of Snoqualmie':'https://www.snoqualmiewa.gov/932/Utility-Billing-Rates',
  'Northshore Utility District':'https://www.nud.net/about-us/contact-us/',
  'Sammamish Plateau Water':'https://spwater.org/319/Contact-the-District',
  'Sammamish Plateau Water and Sewer District':'https://spwater.org/319/Contact-the-District',
  'Northeast Sammamish Sewer and Water District':'https://www.nesswd.org/',
  'NE Sammamish Sewer & Water District':'https://www.nesswd.org/',
  'Coal Creek Utility District':'https://www.ccud.org/',
  'Woodinville Water District':'https://www.woodinvillewater.com/142/Contact',
  'Sallal Water Association':'https://sallal.com/contact-us/',
};
const schools={
  'Bellevue':'https://www.bsd405.org/about-us/schools/find-your-school',
  'Lake Washington':'https://www.lwsd.org/students-families/families/attendance-areas',
  'Issaquah':'https://www.isd411.org/programs-services/buses/find-your-school',
  'Mercer Island':'https://www.mercerislandschools.org/enrollment/boundary-maps',
  'Snoqualmie Valley':'https://www.svsd410.org/about-us/school-district-boundary-map',
  'Northshore':'https://www.nsd.org/schools/get-started/schools-boundaries',
  'Riverview':'https://www.rsd407.org/maps',
  'Renton':'https://www.rentonschools.us/learning-and-teaching/registration/school-boundary-map',
};
const providers={
  'PUGET SOUND ENERGY INC':['Puget Sound Energy','PSE outage map','https://www.pse.com/en/outage/outage-map'],
  'TANNER ELECTRIC COOP':['Tanner Electric','Tanner outage map','https://tannerelectric.outagemap.coop/'],
};
const distanceLabel=m=>m<30?'Under 100\u00a0ft':m<161?Math.round(m/3.048)*10+'\u00a0ft':(m/1609.344).toFixed(1)+'\u00a0mi';
const ready=(value,title,note,rows=[])=>({state:'ready',value,title,note,rows});
const unknownCoverage=(note='The address is outside a mapped service area or too close to a boundary to tell. Check the official source.')=>
  unknown(note,'Coverage unknown');

export function eastAnswers(item,now=Date.now()) {
  const stale=!item.built || now-item.built>7*day || item.built>now+300000;
  let facts;
  try { facts=JSON.parse(item.facts); } catch { /* Missing or malformed records stay unverified. */ }
  if (stale || !Array.isArray(facts) || facts.length!==9) {
    const note=stale?'This snapshot is out of date. Check the official source.':'No unique record for this parcel. Check the official source.';
    return Object.fromEntries(Object.keys(catalog).map(id=>[id,unknown(note)]));
  }
  const [bins,power,water,sewer,school,district,park,stop,station]=facts;
  const results={};
  function area(id,name,note) {
    if (name==='-' && (id==='water'||id==='sewer')) {
      const sewer=id==='sewer';
      const detail=sewer?'No sewer area on the county map. This does not confirm septic service.':
        'No water area on the county map. Check the water system records.';
      return results[id]={...unknownCoverage(detail),source:sewer?'Septic records':'Water systems',
        url:countySite+'dph/health-safety/environmental-health/'+(sewer?'on-site-sewage-systems/oss-system-records':
          'healthy-water-air-soil/drinking-water/more-info-water-systems')};
    }
    if (typeof name!=='string' || !name.trim() || ['?','-','null','undefined'].includes(name)) return results[id]=unknownCoverage();
    const answer=ready(name,name,note);
    const url=id==='school'?schools[name]:utilities[name]||utilities[name.replace(' & ',' and ')];
    if (url) Object.assign(answer,{url,source:id==='school'?'School boundaries':'Utility contacts'});
    results[id]=answer;
  }
  // The county hauler layer disagrees with Renton's published city contract.
  // A Renton postal address outside city limits still uses the mapped hauler.
  if (item.city==='RENTON') {
    const name=localDate(now)<'2027-04-01'?'Republic Services':'Recology';
    results.bins={...ready(name,name,'Renton city collection changes from Republic Services to Recology on April 1, 2027.'),
      source:'Renton collection FAQ',url:'https://yourvoice.rentonwa.gov/solid-waste-provider/widgets/119495/faqs'};
  } else area('bins',bins,'Residential collection area. Check your hauler for pickup days and holiday changes.');
  area('water',water,'Mapped water service area. Confirm individual connections and interruptions with your utility.');
  area('sewer',sewer,'A sewer service area can include homes on septic systems. Confirm the connection with the utility.');
  area('school',school,'District boundary only. Ask the district about individual school assignments.');
  results.council=/^[1-9]$/.test(district)
    ?ready('District '+district,'King County District '+district,'See the council directory for your representative and contact information.')
    :unknownCoverage();
  const provider=item.city==='RENTON' && power==='CITY OF SEATTLE - (WA)'
    ?['Seattle City Light','City Light outage map','https://scl.datacapable.com/map/']:providers[power];
  if (provider) {
    const [name,source,url]=provider;
    results.power={...ready(name,name,'Estimated from 2022 electric service territories. Check the utility for current outages.'),source,url};
  } else results.power=unknownCoverage('We can’t verify the electric provider here. Check your utility bill for outage contacts.');
  const near=(entry,describe)=>Array.isArray(entry) && Number.isFinite(entry[0]) && entry[0]>=0 && entry[1]
    ?describe(distanceLabel(entry[0])):unknown('No location could be verified. Check the official source.');
  results.parks=near(park,d=>ready(park[1]+' · '+d,park[1],
    'Straight-line distance to the mapped center. Check entrances, access and hours before you go.',
    [['Park center',d],['Managed by',park[2]]]));
  results.transit=near(stop,d=>ready('Stop '+stop[1]+' · '+d,'Stop '+stop[1],
    'Straight-line distance. Check Metro for routes, departures and service changes.',
    [['Location',[stop[2],stop[3]].filter(Boolean).join(' & ')],['Direction',stop[4]],['Distance',d]]));
  results.waste=near(station,d=>ready(station[1]+' · '+d,station[1]+' Transfer Station',
    'Nearest mapped county transfer station in a straight line. Check hours, fees and accepted materials.',
    [['Address',station[2]+', '+station[3]],['Distance',d]]));
  return results;
}

export function createServices(request,update) {
  return {run(item) {
    const time='Data downloaded '+localDate(item.built);
    for(const [id,answer] of Object.entries(eastAnswers(item))) update(id,answer,time);
  }};
}
