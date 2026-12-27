import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { countyPostalCities, eastCities } from './eastside.mjs';

const county='https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services/';
const electric='https://services6.arcgis.com/tboeqGwETr5ppr5Q/arcgis/rest/services/Electric_Retail_Service_Territories';
const names=cities=>cities.map(city=>"'"+city.toUpperCase()+"'").join(',');
const layers={
  parcels:['PARCEL_ADDRESS_PUB_AREA_3069','ADDR_FULL,CTYNAME,POSTALCTYNAME,ZIP5,LAT,LON',
    '(CTYNAME IN ('+names(eastCities)+') OR (CTYNAME IS NULL AND POSTALCTYNAME IN ('+
    names(countyPostalCities)+'))) AND LAT IS NOT NULL AND LON IS NOT NULL'],
  bins:['WASTE_HAULER_SERVICE_AREA_840','Hauler'],
  power:[electric,'NAME,YEAR',"NAME LIKE 'PUGET SOUND%' OR NAME LIKE 'CITY OF SEATTLE%' OR NAME LIKE 'TANNER%' OR NAME LIKE '%SNOHOMISH%'"],
  water:['WTR_SERV_AREA_271','NAME'],
  sewer:['SEWER_SERV_AREA_2871','NAME'],
  school:['SCHDST_AREA_416','NAME'],
  council:['KCCDST_AREA_185','KCCDST'],
  parks:['PARK_AREA_228','SITENAME,MANAGER',"SITETYPE='Park Site' AND OWNERTYPE IN ('City','County','King County Parks','State','Park District') AND SITENAME IS NOT NULL"],
  transit:['TRANSITSTOP_POINT_2648','STOP_ID,BEARING_CODE,ON_STREET_NAME,HASTUS_CROSS_STREET_NAME',
    "IN_SERVICE_FLAG='Y' AND STOP_STATUS='ACT' AND ROUTE_LIST IS NOT NULL"],
  waste:['SW_FACILITIES_POINT_550','SITENAME,SITEADDR,CITY',"OWNER='King County' AND SITETYPE='Transfer Station' AND IsActive='Yes'"],
};

async function query(url,params) {
  for (let attempt=1;;attempt++) {
    try {
      const response=await fetch(url+'?'+new URLSearchParams({f:'json',...params}),
        {signal:AbortSignal.timeout(60000)});
      if (!response.ok) throw Error('HTTP '+response.status);
      const data=await response.json();
      if (data.error) throw Error(data.error.message);
      return data;
    } catch (error) {
      if (attempt===3) throw error;
      await wait(1000*attempt);
    }
  }
}

async function download(id) {
  const [name,outFields,where='1=1']=layers[id];
  const base=(name===electric?name:county+name)+'/FeatureServer/0/query';
  const {count}=await query(base,{where,returnCountOnly:true});
  if (!(count>0)) throw Error('Empty '+id);
  const items=[];
  const pointOnly=id==='parks';
  const pageSize=id==='parcels'?12000:1000;
  while (items.length<count) {
    const data=await query(base,{
      where,outFields,orderByFields:name===electric?'OBJECTID_1':'OBJECTID',
      resultType:'standard',resultOffset:items.length,resultRecordCount:Math.min(count-items.length,pageSize),
      returnGeometry:id!=='parcels' && !pointOnly,outSR:4326,
      ...(pointOnly?{returnCentroid:true}:{}),
    });
    if (!data.features?.length) throw Error('Incomplete '+id);
    items.push(...data.features);
  }
  if (items.length!==count) throw Error('Layer changed during build: '+id);
  await writeFile('.cache/eastside/'+id+'.json',JSON.stringify(items));
  console.log('Eastside',id,items.length);
}

const queue=Object.keys(layers);
async function worker() {
  while (queue.length) {
    const id=queue.shift();
    try { await download(id); }
    catch (error) { throw Error('Eastside '+id+' download failed',{cause:error}); }
  }
}
await mkdir('.cache/eastside',{recursive:true});
const built=Date.now();
await Promise.all([worker(),worker(),worker()]);
await writeFile('.cache/eastside/built.json',JSON.stringify(built));
