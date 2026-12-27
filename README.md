# Seattle Scout

[Seattle Scout](https://seattle.bariskasikci.org/) is an independent, unofficial guide to nine Seattle services. Select a street address to check them together. Confirmed street addresses are saved in this browser automatically and can be removed under **Saved places**.

## Build locally

Use Node.js 22+ and Rust 1.70+. Run `node scripts/build.mjs`, then `node --test` and `node scripts/serve.mjs 18744 0 dist --refresh`. Visit [the local preview](http://127.0.0.1:18744/).

GitHub Actions publishes only the compiled dist directory. A full rebuild is scheduled daily. A five-minute schedule and manual refreshes reuse data from the same revision and publish a new snapshot of power, water and snow. GitHub may delay or drop scheduled jobs. The build retries missing boundaries and refuses to publish a backlog above eight missing active versions. If the timestamp in `data/reports.json` stops advancing, run **Publish Seattle Scout** manually on main and check its log. On first lookup, a complete report less than five minutes old can appear with an “As of” time while the browser checks each feed directly. Expired snapshots are skipped. A failed check replaces the provisional answer with an unverified state. Check again goes straight to the live feeds.

Only the deploy job receives Pages write access. It runs on `main` after the build and tests pass. All action references are pinned to full commit IDs. Check upstream releases before updating those pins. Keep the Pages domain verification TXT record in DNS and remove any Pages CNAME before retiring the site.

### Automatic refresh

After each build on `main`, **Publish Seattle Scout** starts [Schedule next Seattle refresh](.github/workflows/refresh.yml) with the Pages run ID. This happens in parallel with deployment. Both jobs use an explicit dispatch because a bot-triggered publish may not generate another `workflow_run` event. GitHub holds the timer job in a separate `refresh-delay` environment for four minutes. The job waits out any remainder of five minutes from the previous run's creation, then requests one refresh of `pages.yml` at `main`. Runner queues and slow builds can extend the interval. The native cron remains enabled as a backup. The two jobs that request runs never check out code. Each uses a temporary token with Actions write permission for dispatch and no Pages or contents write access.

Keep the `refresh-delay` environment restricted to protected branches with a four-minute wait timer. The job fails closed if it starts early. A newer release supersedes an old timer. Three consecutive unsuccessful releases stop retries until a successful push, schedule or manual run restarts them. Disable **Schedule next Seattle refresh** to stop the timer and cancel any waiting run. The separate native schedules remain active.

Verify automation in Actions by following a successful timer's log to the next **Publish Seattle Scout** run. Expect `workflow_dispatch` by `github-actions[bot]` for the timer and `schedule` for GitHub cron. Check that the timestamp in [the public reports](https://seattle.bariskasikci.org/data/reports.json) advances after deployment.

The production benchmark records `siteBytes` from the site origin and `bytes` from all origins, including the direct live feeds. Cold traffic varies by area, input speed and current reports. Typing a street number waits 200 ms before loading an intermediate group. Adding a street name starts the request immediately.

The manual **Check production lookup times** workflow runs `benchmarks/lookup.cjs` with Chrome and Playwright 1.58.2 against the public URL. It records 30 cold and repeat visits each. Run `node benchmarks/check.mjs <results.jsonl>` to check a new series. All 30 fresh contexts must show nine successful results, with the direct checks completed in less than 1,000 ms on every visit. The workflow is independent of the publishing schedule.

Choose the **eastside** option for five cold and repeat pairs in each of the six priority cities. The default still tests Seattle. To reproduce the Eastside run with Playwright available, use `node benchmarks/lookup.cjs .cache/east-times.jsonl 30 https://seattle.bariskasikci.org/ --eastside` with a fresh output file and `node benchmarks/check.mjs .cache/east-times.jsonl --eastside`. The timer includes navigation, matching and selecting the address. It ends when all nine mapped results are shown. It excludes any later visit to a linked agency website.

## Eastside coverage

[Open Seattle Scout](https://seattle.bariskasikci.org/) and use the same search box for either region. Try **450 110th Ave NE, Bellevue**. Add the city or ZIP if multiple towns use the same street name. The page covers Bellevue, Redmond, Kirkland, Issaquah, Sammamish, Mercer Island, Beaux Arts, Bothell (King County portion), Carnation, Clyde Hill, Duvall, Hunts Point, Kenmore, Medina, Newcastle, North Bend, Snoqualmie, Woodinville and Yarrow Point. Only mapped parcel addresses are included. Some individual buildings and units have no separate entry.

Each full build matches [King County public parcel addresses](https://www.arcgis.com/home/item.html?id=203f285e0db44975abc96940345f1454) against the following public layers. No owner or mailing information is requested.

- [Garbage collection](https://www.arcgis.com/home/item.html?id=5a6d22048b684e2ca1bb9840beb93251), [water](https://www.arcgis.com/home/item.html?id=9eea77554b4d43b283fd81059f5a8d9f) and [sewer](https://www.arcgis.com/home/item.html?id=c03ea3481bb74540a26b132f265ad49a) are mapped providers. Confirm actual service and pickup days with the provider.
- [Electric territories](https://www.arcgis.com/home/item.html?id=9e155fedbb324335931f77b9b8956627) are estimates from 2022. The power card links to the [PSE](https://www.pse.com/en/outage/outage-map) or [Tanner](https://tannerelectric.outagemap.coop/) outage map. It makes no determination about live outage status. Ambiguous borders and unexpected territory codes stay unverified.
- [School districts](https://www.arcgis.com/home/item.html?id=ff3fd774c20247909813b858b2b85bb5) and [King County Council districts](https://www.arcgis.com/home/item.html?id=44188702a83b41dca9e34ad2f3294d43) are determined by the parcel location. Check school assignments and current representatives with the linked offices.
- The closest [transit stop](https://www.arcgis.com/home/item.html?id=554131a77997491bb84114223da5511d), [public park center](https://www.arcgis.com/home/item.html?id=cde46d58c5f1458bab4ac0c984540a19) and [county transfer station](https://www.arcgis.com/home/item.html?id=abd49cccb693432fabfb373d55899f4b) use approximate straight-line distances. They do not predict routes, access, hours or availability.

The daily build merges Seattle and Eastside records into 2,357 shared files under `places/`. Each file carries the Eastside snapshot time. The page shows nine services for the selected address. If two cities have an exact match, choose one or add a city or ZIP. The five-minute Seattle report refresh reuses them. Snapshots older than seven days are marked unverified, and the original source records may be older. [King County GIS terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) apply. Do not resell the data.

Matching happens in the browser. The host sees the requested number group, never the typed street as a query. One Saved places list includes prior Seattle and Eastside entries. Clearing it removes both lists from this browser profile. Private mode applies to both regions in this tab. The page starts Seattle’s citywide reports on load without sending the search text. Eastside results use the address file alone.

Run `node scripts/build.mjs` for the first build. After UI edits run `node scripts/pack.mjs` to recreate the shared page. Older Eastside bookmarks redirect to the main search. Run `node --test tests/eastside.test.mjs` and, with the local preview and Playwright available, `node benchmarks/eastside.cjs http://127.0.0.1:18744/`.

## Scope of the nine answers

| Service | What is checked |
| --- | --- |
| [Bin collection](https://myutilities.seattle.gov/eportal/#/accountlookup/calendar) | Residential garbage, compost and alternating recycling routes. The estimate includes Thanksgiving, Christmas and New Year’s Day delays. Confirm exceptions and multifamily service with SPU. |
| [Power](https://scl.datacapable.com/map/) | Live Seattle City Light report boundaries. Missing geometry, ambiguous edges and underground networks can prevent a negative answer. No individual meter status. |
| [Water](https://maps.seattle.gov/spu/wateroutage/) | SPU active and scheduled outage polygons within its mapped retail area. Expired upcoming notices at the address produce an unverified result. |
| [Snow](https://maps.seattle.gov/winterweather/map) | SDOT vehicle tracks within a quarter mile over 12 hours. Tracks cannot establish road safety. |
| [Parking](https://experience.arcgis.com/experience/95dfb37c4aed42df874729850f4f89d3) | Nearest mapped block face within 100 meters, standard posted schedule data and permit zone where available. Always check actual signs. |
| [Potholes](https://seattlecitygis.maps.arcgis.com/apps/webappviewer/index.html?id=5e2cdf9d8735428cb6405db64de6ce8e) | Pending work and recent repairs within a quarter mile. The repair window is 90 days. |
| [Construction](https://web.seattle.gov/sdci/shapingseattle/buildings) | Geocoded building and land use applications within a quarter mile over 365 days. Excludes canceled, denied, expired and withdrawn records. |
| [Park restrooms](https://seattle.gov/parks/about-us/plans-and-reports/find-a-restroom-in-a-park) | Straight-line distance to a public facility listed open. The inventory can lag maintenance and closures. |
| [Council](https://maps.seattle.gov/find-your-district) | Geographic district and representative from the published member directory. |

The browser stops showing local permit and pothole results after three days, and other local snapshot results after seven. The pothole layer also needs a recent city edit. An individual source record can be older than the snapshot. Live results describe the check time on the detail page. Open a city link if the data is missing or uncertain.

The optional browser checks use the same Chrome and Playwright installation as the benchmark. With the local server running, use `node benchmarks/smoke.cjs` to check desktop, mobile, storage and privacy behavior with simulated city responses. Run `node benchmarks/live.cjs` to verify the HTTPS redirect, all nine answers, individual removal, private mode and bulk removal on the published site in fresh browser profiles.

## Address privacy

Automatic saving is on by default. **Private mode** clears the current search, hides previously saved places and pauses address saving for this tab, including reloads when tab storage is available. Turning it off leaves earlier saved places intact. It does not anonymize traffic or clear browser history. In normal mode, choose **Saved places** and **Clear all saved addresses** to remove this site's address list from this browser profile. Confirm the prompt to finish.

## How it works

- `scripts/build.mjs` combines [King County address points](https://www5.kingcounty.gov/sdc/?Layer=address_point) with [Seattle address records](https://www.arcgis.com/home/item.html?id=5ef414c3cf73436a84bff413129e67e7). The Rust indexer inherited from Seattle Power groups house numbers into 259 shared files under 32 KiB compressed each. The final search files combine Seattle rows from this index with the separately prepared Eastside records.
- `scripts/download.mjs`, `scripts/areas.mjs` and `scripts/services.mjs` join the public GIS layers to street points, precompute route and district facts, and group nearby records into overlapping area files. The December 22 review build contained 236,135 Seattle-labeled address rows and 518 regional area files. Row counts include aliases and are not counts of unique homes.
- `docs/app.mjs` matches addresses on-device and displays results progressively. `docs/services.mjs` computes the snapshot results. `docs/live.mjs` and `docs/outages.mjs` check public reports. Geometry caching uses the ID, update time, start time, pin and customer count. A shape never establishes whether a report is still active.
- The build checks service coverage for each single address point. Ambiguous points and network or boundary cases still load the full service map. For each validated outage shape, the build records an outward-rounded rectangle covering every ring. Only a matching live version outside the address uncertainty margin can skip its rings. A possible overlap loads exact geometry from one of 32 shared files, with the original full index as a fallback for older releases and large overlaps. Missing or changed areas still require verification.
- The release uses a Content Security Policy with exact hashes for its two scripts and stylesheet. Only this origin and the three live data hosts are allowed for data requests. Keep any login cookies on other sites host-only, since a parent-domain cookie can be sent with the initial page request.
- No analytics, account or third-party address search. The host sees shared street groups and approximate area files. A unique exact suggestion can start loading its shared area file before confirmation. When one to four public outage boundaries are missing, the browser can request those by report ID as soon as the citywide feed arrives. Larger batches wait for an address match. Each live check fetches at most eight additional power boundaries across all suggestions. If coverage is incomplete, Scout can confirm a matching outage but cannot report an all-clear. Check again continues with any verified versions saved in this tab. In normal mode, only confirmation saves the address or displays results. SDOT may receive an approximate bounding box when citywide tracks are truncated. Public APIs also see ordinary network metadata. Anyone using this browser profile can see saved addresses. Only matched street labels are saved, without apartment details or unconfirmed input. If storage is blocked, the results still work. Extra versioned public shapes may be cached in tab storage. The typed street and apartment number are never sent as a search query.
- Public data from Seattle, Seattle City Light, Seattle Public Utilities, SDOT, Seattle Parks and [King County GIS](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights). The data is supplied as available without warranties. Do not resell King County data.
