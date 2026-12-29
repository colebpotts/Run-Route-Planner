# RunRoutr

Running loops from any address. Pick a start point and a distance, and get up to three routes to choose from.

**Try it: [run-routr.vercel.app](https://run-routr.vercel.app/)**

## What it does

- Starts from an address, a park, a landmark or your current location
- Offers up to three different loops close to the distance you asked for, each rated and explained
- Shows the climb and an estimated time at your own pace
- Shares a route with a link that opens the same loop
- Gives turn-by-turn directions
- Exports GPX for Garmin watches

No account needed.

## How a route is made

Mapbox can find a walking route between points. It can't answer "give me a 5 km loop from here", so the app works that out:

1. **Draw** eight simple loops around the start, one for each direction.
2. **Ask** Mapbox to fit all eight to real streets at the same time.
3. **Correct** the ones at the wrong distance. If a loop came back 20% too long, shrink it and ask again. Two corrections at most.
4. **Score** each one. Distance matters most, then repeated stretches, turns and bigger roads. Paths and parks help.
5. **Pick** the best three that don't share most of their streets.
6. **Measure** how much each of those three climbs.

One search uses at most 24 route lookups, usually fewer.

| Where | What |
|---|---|
| `lib/routing/generate.ts` | The five steps above |
| `lib/routing/score.ts` | How routes are scored and rated |
| `lib/routing/elevation.ts` | Adds up the climb from terrain data |
| `lib/routing/steps.ts` | Turns Mapbox steps into short directions |
| `app/api/route` | Checks the request, runs the search |
| `lib/places.ts` | Address and place search |
| `app/components/RunPlanner.tsx` | The page |

## Privacy

- The app only asks for your location when you tap "Use my location".
- Start points are rounded to about 1 km before they go to analytics.
- Address search starts near the city your connection comes from. That isn't saved.
- Typed addresses are hidden from analytics.
- A shared link keeps the route after the `#`, which browsers don't send to servers. Anyone with the link can see where the run starts.

## Known limits

- "Paths and parks" is a guess from street names. Mapbox only gives road types for driving routes.
- Climb is an estimate. Ground height is read every 30 m and smoothed, and bridges are recognized by name.
- The time estimate uses your pace for the whole route. It doesn't slow you down for hills.
- Usage limits are counted per server instance, not across all of them.

## Get a route onto a Garmin watch

- **Garmin Connect (recommended):** import the GPX file, save it as a course, then sync your watch.
- **USB:** copy the file to `/Garmin/NewFiles`. Many watches import it when you unplug.

## Run it locally

You need Node.js 22 or later and a free Mapbox account.

```bash
npm install
npm run dev
```

Create `.env.local`:

```bash
NEXT_PUBLIC_MAPBOX_TOKEN=   # draws the map, visible in the browser
MAPBOX_SECRET_TOKEN=        # finds routes and addresses, stays on the server
NEXT_PUBLIC_POSTHOG_KEY=    # optional
NEXT_PUBLIC_POSTHOG_HOST=   # optional
```

Before you push:

```bash
npm run lint
npm test
npm run build
```

Built with Next.js, TypeScript, Tailwind CSS and Mapbox.
