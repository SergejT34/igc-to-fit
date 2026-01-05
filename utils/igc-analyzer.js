class RadCoord {
    constructor(lat, lon, ele, timestamp) {
        this.lat = lat;
        this.lon = lon;
        this.ele = ele;
        this.timestamp = timestamp;
    }
}

class SpecialSegment {
    constructor(idxStart, idxEnd, typePoint) {
        this.idxStart = idxStart;
        this.idxEnd = idxEnd;
        this.typePoint = typePoint;
    }
}

class ProgSegment {
    constructor(pCategory, pTimestamp, pTime, pElapsed, pAlt, pData1, pData2, pCoords) {
        this.category = pCategory; // K  Take Off L  Landing  T thermal  G  Glide   D  Dive
        this.timestamp = pTimestamp;
        this.time = pTime;
        this.elapsed = pElapsed;
        this.alt = pAlt;
        this.data1 = pData1;
        this.data2 = pData2;
        this.coords = pCoords;
    }
}

class IGCAnalyzer {
    constructor() {
        this.elevation = [];
        this.thermals = [];
        this.dives = [];
        this.glides = [];
        this.course = [];
        this.geoThermals = {};
        this.geoGlides = {};
        this.maxaltitudegain = 0;
        this.bestGain = 0;
        this.bestThermalClimb = 0;
        this.bestGainEnd = undefined;
        this.bestGlide = 0.0;
        this.bestGlideEnd = undefined;
        this.progressValue = 0.7;
        this.avgThermalClimb = 0;
        this.avgThermalEffi = 0;
        this.avgTransSpeed = 0;
        this.extractTime = 0;
        this.percThermals = 0;
        this.percGlides = 0;
        this.percDives = 0;

        this.R = 6371000.0;
        this.cardinals = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
        this.UNKNOWN = 0;
        this.THERMAL = 1;
        this.GLIDE = 2;
        this.DIVE = 3;
    }

    compute(fixes) {
        const { t, coords } = this._prepareData(fixes);
        const n = coords.length;
        const dt = this._calculateDt(fixes, n);
        const s = this._calculateCumulativeDistance(coords, n);
        const { speed, climb, progress } = this._calculateFlightMetrics(coords, t, s, n, dt);
        const state = this._initializeState(n);

        const lstGlide = this._detectSegments(progress, (p) => p >= this.progressValue, this.GLIDE);
        this._condenseSegments(lstGlide, state, t, 60);

        const lstDive = this._detectSegments(progress, (p, c) => p < this.progressValue && c < 1.0, this.DIVE, climb);
        this._condenseSegments(lstDive, state, t, 30, (s, e) => coords[e].ele - coords[s].ele < -100);

        const lstThermal = this._detectSegments(progress, (p, c, sp) => (p < this.progressValue && c > 0.0) || (sp < 10.0 && c > 0.0), this.THERMAL, climb, speed);
        this._condenseSegments(lstThermal, state, t, 60);

        this._processState(state, t, coords, climb);
        this._fillProgressList(fixes);
    }

    _prepareData(fixes) {
        const t = [];
        const coords = [];
        let totalDistance = 0;

        for (const f of fixes) {
            t.push(f.timestamp / 1000);
            const rad_lat = (Math.PI * f.latitude) / 180.0;
            const rad_lon = (Math.PI * f.longitude) / 180.0;
            const ele = f.gpsAltitude;
            const _coord = new RadCoord(rad_lat, rad_lon, ele, f.timestamp);
            const coords_len = coords.push(_coord);

            if (coords_len > 1) {
                totalDistance += this._distanceTo(_coord, coords[coords_len - 2]);
            }
            f['distance'] = totalDistance;
        }

        return { t, coords };
    }

    _calculateDt(fixes, n) {
        let dt = 20;
        const period = Math.floor((fixes[n - 1].timestamp - fixes[0].timestamp) / 1000 / n);
        if (dt < 2 * period) dt = Math.floor(2 * period);
        return dt;
    }

    _calculateCumulativeDistance(coords, n) {
        const s = [0.0];
        for (let i = 1; i < n; i++) {
            s.push(s[i - 1] + this._distanceTo(coords[i - 1], coords[i]));
        }
        return s;
    }

    _calculateFlightMetrics(coords, t, s, n, dt) {
        const speed = [];
        const climb = [];
        const progress = [];

        let i0 = 0;
        let i1 = 0;

        for (let i = 1; i < n; i++) {
            const t0 = (t[i - 1] + t[i]) / 2 - dt / 2;
            while (t[i0] <= t0) {
                i0 += 1;
            }

            let coord0, s0;
            if (i0 === 0) {
                coord0 = coords[0];
                s0 = s[0];
            } else {
                const delta0 = (t0 - t[i0 - 1]) / (t[i0] - t[i0 - 1]);
                coord0 = this._interpolate(coords[i0 - 1], coords[i0], delta0);
                s0 = (1.0 - delta0) * s[i0 - 1] + delta0 * s[i0];
            }

            const t1 = t0 + dt;
            while (i1 < n && t[i1] < t1) {
                i1 += 1;
            }

            let coord1, s1;
            if (i1 === n) {
                coord1 = coords[n - 1];
                s1 = s[n - 1];
            } else {
                const delta1 = (t1 - t[i1 - 1]) / (t[i1] - t[i1 - 1]);
                coord1 = this._interpolate(coords[i1 - 1], coords[i1], delta1);
                s1 = (1.0 - delta1) * s[i1 - 1] + delta1 * s[i1];
            }

            const ds = s1 - s0;
            const dz = coord1.ele - coord0.ele;
            const dp = this._distanceTo(coord0, coord1);

            let valProgress = 0.0;
            if (ds !== 0.0) {
                if (dp > ds) {
                    valProgress = 1.0;
                } else {
                    valProgress = dp / ds;
                }
            }

            speed.push((3.6 * ds) / dt);
            climb.push(dz / dt);
            progress.push(valProgress);
        }

        return { speed, climb, progress };
    }

    _initializeState(n) {
        return new Array(n - 1).fill(this.UNKNOWN);
    }

    _detectSegments(data, condition, type, ...args) {
        const segments = [];
        let inSegment = false;
        let startPoint = 0;

        for (let j = 1; j < data.length; j++) {
            const conditionArgs = [data[j], ...args.map(arg => arg[j])];
            if (condition(...conditionArgs)) {
                if (!inSegment) {
                    startPoint = j;
                    inSegment = true;
                }
            } else {
                if (inSegment) {
                    segments.push(new SpecialSegment(startPoint, j, type));
                    inSegment = false;
                }
            }
        }
        return segments;
    }

    _condenseSegments(segments, state, t, mergeThreshold, condition = () => true) {
        let mergeZone = false;
        let realStart = 0;

        for (let i = 0; i < segments.length; i++) {
            const nextPrevDelta = (i < segments.length - 1) ? t[segments[i + 1].idxStart] - t[segments[i].idxEnd] : 100;

            if (nextPrevDelta < mergeThreshold) {
                if (!mergeZone) {
                    mergeZone = true;
                    realStart = segments[i].idxStart;
                }
            } else {
                const realEnd = mergeZone ? segments[i].idxEnd : segments[i].idxEnd;
                if (!mergeZone) {
                    realStart = segments[i].idxStart;
                }

                if (condition(realStart, realEnd)) {
                    for (let k = realStart; k < realEnd; k++) {
                        state[k] = segments[i].typePoint;
                    }
                }
                mergeZone = false;
            }
        }
    }

    _processState(state, t, coords, climb) {
        let i = 0;
        while (i < state.length - 1) {
            const startPoint = i;
            const currState = state[i];
            let endPoint = i;
            while (endPoint < state.length && state[endPoint] === currState) {
                endPoint++;
            }
            i = endPoint;

            const diffT = t[endPoint] - t[startPoint];
            const diffEle = coords[endPoint].ele - coords[startPoint].ele;

            if (currState === this.THERMAL && diffT >= 60 && diffEle > 100) {
                this._addDetails(startPoint, endPoint, this.THERMAL, t, coords, climb);
            } else if (currState === this.DIVE && diffT >= 30 && diffEle / diffT < -2) {
                this._addDetails(startPoint, endPoint, this.DIVE, t, coords, climb);
            } else if (currState === this.GLIDE && this._distanceTo(coords[startPoint], coords[endPoint]) >= 2000) {
                this._addDetails(startPoint, endPoint, this.GLIDE, t, coords, climb);
            }
        }
    }

    _addDetails(idxStart, idxEnd, category, t, coords, climb) {
        const segment = { idxStart, idxEnd };
        const coord0 = coords[idxStart];
        const coord1 = coords[idxEnd];
        let total_dz_positive = 0;
        let total_dz_negative = 0;
        let peak_climb_max = 0;
        let peak_climb_min = 0;
        let climb_max = 0;
        let climb_min = 0;

        const dp = this._distanceTo(coord0, coord1);
        for (let i = idxStart; i < idxEnd; i++) {
            const dz = coords[i + 1].ele - coords[i].ele;
            const dt = t[i + 1] - t[i];
            if (dz > 0) total_dz_positive += dz;
            else if (dz < 0) total_dz_negative += dz;
            const peak_climb = dz / dt;
            if (peak_climb > peak_climb_max) peak_climb_max = peak_climb;
            if (peak_climb < peak_climb_min) peak_climb_min = peak_climb;
            const currClimb = climb[i];
            if (currClimb > climb_max) climb_max = currClimb;
            if (currClimb < climb_min) climb_min = currClimb;
        }

        const dz = coords[idxEnd].ele - coords[idxStart].ele;
        const dt = t[idxEnd] - t[idxStart];
        const theta = this._initial_bearing(coord0, coord1);
        const deltaAlt = Math.round(dz);

        if (deltaAlt > this.bestGain) {
            this.bestGain = deltaAlt;
            this.bestGainEnd = idxEnd;
            this.bestThermalClimb = dz / dt;
        }

        segment.deltaAlt = deltaAlt;
        segment.climbAverage = dz / dt;
        segment.climbMax = climb_max;
        segment.climbPeakMax = peak_climb_max;
        const divisor = dt * climb_max;
        segment.efficiency = (divisor === 0) ? -1 : Math.round((100.0 * dz) / divisor);
        segment.bruteDistance = dp;

        if (dp > this.bestGlide) {
            this.bestGlide = dp;
            this.bestGlideEnd = idxEnd;
        }

        segment.distance_metres = dp;
        segment.average_ld = -dp / dz;
        segment.average_speed = (3.6 * dp) / dt;
        segment.maximum_descent = climb_min;
        segment.peak_descent = peak_climb_min;
        segment.start_time = coord0.timestamp;
        segment.finish_time = coord1.timestamp;
        segment.start_altitude = coord0.ele;
        segment.finish_altitude = coord1.ele;
        segment.accumulated_altitude_gain = total_dz_positive;
        segment.accumulated_altitude_loss = total_dz_negative;
        segment.drift_direction = this._rad_to_cardinal(theta + Math.PI);
        segment.duration = dt;
        segment.category = category;

        switch (category) {
            case this.THERMAL:
                this.thermals.push(segment);
                break;
            case this.GLIDE:
                this.glides.push(segment);
                break;
            case this.DIVE:
                this.dives.push(segment);
                break;
        }
    }

    _fillProgressList(fixes) {
        const totPeriod = Math.floor((fixes[fixes.length - 1].timestamp - fixes[0].timestamp) / 1000);

        const dateTkoff = new Date(fixes[0].timestamp);
        const hTkoff = `${String(dateTkoff.getHours()).padStart(2, '0')}:${String(dateTkoff.getMinutes()).padStart(2, '0')}:${String(dateTkoff.getSeconds()).padStart(2, '0')}`;
        const progTkoff = new ProgSegment('K', fixes[0].timestamp, hTkoff, 0, fixes[0].gpsAltitude, '', '', '');
        this.course.push(progTkoff);

        const dateLand = new Date(fixes[fixes.length - 1].timestamp);
        const hLand = `${String(dateLand.getHours()).padStart(2, '0')}:${String(dateLand.getMinutes()).padStart(2, '0')}:${String(dateLand.getSeconds()).padStart(2, '0')}`;
        const totalFormatted = new Date(totPeriod * 1000).toUTCString().match(/(\d\d:\d\d)/)[0];
        const progLand = new ProgSegment('L', fixes[fixes.length - 1].timestamp, hLand, totalFormatted, fixes[fixes.length - 1].gpsAltitude, '', '', '');
        this.course.push(progLand);

        let totThermals = 0;
        let totAvgThermalClimb = 0;
        let totAvgThermalEffi = 0;

        for (const thermal of this.thermals) {
            const dateEnd = new Date(thermal.finish_time);
            const hEnd = `${String(dateEnd.getHours()).padStart(2, '0')}:${String(dateEnd.getMinutes()).padStart(2, '0')}:${String(dateEnd.getSeconds()).padStart(2, '0')}`;
            const elapsedSeconds = (thermal.finish_time - fixes[0].timestamp) / 1000;
            const elapsedFormatted = new Date(elapsedSeconds * 1000).toUTCString().match(/(\d\d:\d\d)/)[0];
            const segCoords = `${(Math.round(fixes[thermal.idxStart].latitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[thermal.idxStart].longitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[thermal.idxEnd].latitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[thermal.idxEnd].longitude * 100000) / 100000).toFixed(5)}`;
            const progTh = new ProgSegment('T', thermal.finish_time, hEnd, elapsedFormatted, thermal.finish_altitude, thermal.deltaAlt, thermal.climbAverage, segCoords);
            this.course.push(progTh);

            totAvgThermalClimb += thermal.climbAverage;
            totAvgThermalEffi += thermal.efficiency;
            totThermals += thermal.duration;
        }

        if (this.thermals.length > 0) {
            this.avgThermalClimb = totAvgThermalClimb / this.thermals.length;
            this.avgThermalEffi = totAvgThermalEffi / this.thermals.length;
        } else {
            this.avgThermalClimb = 0.0;
        }

        let totGlides = 0;
        let totSpeed = 0;

        for (let i = 0; i < this.glides.length; i++) {
            const glide = this.glides[i];
            if (i === 0) {
                this.extractTime = (glide.start_time - fixes[0].timestamp) / 1000;
            }
            const dateEnd = new Date(glide.finish_time);
            const hEnd = `${String(dateEnd.getHours()).padStart(2, '0')}:${String(dateEnd.getMinutes()).padStart(2, '0')}:${String(dateEnd.getSeconds()).padStart(2, '0')}`;
            const elapsedSeconds = (glide.finish_time - fixes[0].timestamp) / 1000;
            const elapsedFormatted = new Date(elapsedSeconds * 1000).toUTCString().match(/(\d\d:\d\d)/)[0];
            const segCoords = `${(Math.round(fixes[glide.idxStart].latitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[glide.idxStart].longitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[glide.idxEnd].latitude * 100000) / 100000).toFixed(5)},${(Math.round(fixes[glide.idxEnd].longitude * 100000) / 100000).toFixed(5)}`;
            const progGl = new ProgSegment('G', glide.finish_time, hEnd, elapsedFormatted, glide.finish_altitude, (glide.distance_metres / 1000).toFixed(2), Math.round(glide.average_speed), segCoords);
            this.course.push(progGl);

            totSpeed += glide.average_speed;
            totGlides += glide.duration;
        }

        this.avgTransSpeed = (this.glides.length > 0) ? totSpeed / this.glides.length : 0;

        const totDives = this.dives.reduce((acc, dive) => acc + dive.duration, 0);

        this.course.sort((a, b) => a.timestamp - b.timestamp);

        this.percThermals = totThermals / totPeriod;
        this.percGlides = totGlides / totPeriod;
        this.percDives = totDives / totPeriod;
    }

    _distanceTo(c, other) {
        let d = Math.sin(c.lat) * Math.sin(other.lat) + Math.cos(c.lat) * Math.cos(other.lat) * Math.cos(c.lon - other.lon);
        let res = 0;
        if (d < 1.0) res = this.R * Math.acos(d);

        return res;
    }

    _interpolate(c, other, delta) {
        let d = Math.sin(c.lat) * Math.sin(other.lat) + Math.cos(c.lat) * Math.cos(other.lat) * Math.cos(other.lon - c.lon);
        if (d < 1.0) d = delta * Math.acos(d);
        else d = 0.0;
        let y = Math.sin(other.lon - c.lon) * Math.cos(other.lat);
        let x = Math.cos(c.lat) * Math.sin(other.lat) - Math.sin(c.lat) * Math.cos(other.lat) * Math.cos(other.lon - c.lon);
        let theta = Math.atan2(y, x);
        let lat = Math.asin(Math.sin(c.lat) * Math.cos(d) + Math.cos(c.lat) * Math.sin(d) * Math.cos(theta));
        let lon = c.lon + Math.atan2(Math.sin(theta) * Math.sin(d) * Math.cos(c.lat), Math.cos(d) - Math.sin(c.lat) * Math.sin(lat));
        let ele = (1.0 - delta) * c.ele + delta * other.ele;

        return new RadCoord(lat, lon, ele);
    }

    _rad_to_cardinal(rad) {
        let res = '';
        while (rad < 0.0) {
            rad += 2 * Math.PI;
        }
        let idx = Math.trunc(((8 * rad) / Math.PI + 0.5) % 16);
        if (idx >= 0 && idx < this.cardinals.length) res = this.cardinals[idx];

        return res;
    }

    _initial_bearing(c, other) {
        let y = Math.sin(other.lon - c.lon) * Math.cos(other.lat);
        let x = Math.cos(c.lat) * Math.sin(other.lat) - Math.sin(c.lat) * Math.cos(other.lat) * Math.cos(other.lon - c.lon);

        return Math.atan2(y, x);
    }
}

export default IGCAnalyzer;
