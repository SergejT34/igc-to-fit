import * as fs from 'node:fs';
import { Encoder, Profile } from '@garmin/fitsdk';
import IGCAnalyzer from './utils/igc-analyzer.js';

export function convertIgcToFit(igcData, outputPath) {
    const igcAnalyzer = new IGCAnalyzer();
    try {
        console.log(`Converting IGC data to FIT format...`);

        // Get timezone from igcData.timezone
        const timezone = igcData.timezone;
        let tzOffsetSeconds = 0;

        if (timezone) {
            // Parse timezone value (assumed to be in hours)
            tzOffsetSeconds = parseFloat(timezone) * 3600; // Convert hours to seconds
            const sign = tzOffsetSeconds >= 0 ? '+' : '-';
            const hours = Math.abs(Math.floor(parseFloat(timezone)));
            const minutes = Math.abs(Math.floor((parseFloat(timezone) % 1) * 60));
            console.log(`Adjusting timestamps to timezone UTC${sign}${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`);
        } else {
            console.log(`No timezone information found. Using UTC timestamps.`);
        }

        igcAnalyzer.compute(igcData.fixes);
        // Create a new FIT encoder
        const encoder = new Encoder();

        // FIT timestamps are seconds since UTC 00:00 Dec 31, 1989
        // JavaScript timestamps are milliseconds since Jan 1, 1970
        // FIT timestamp offset in seconds: 631065600
        const FIT_TIMESTAMP_OFFSET = 631065600;

        // Convert JavaScript timestamp (ms) to FIT timestamp (s) with timezone adjustment
        const toFitTimestamp = (jsTimestamp) => {
            // Add timezone offset (in seconds) to convert UTC to specified timezone
            return Math.floor(jsTimestamp / 1000) - FIT_TIMESTAMP_OFFSET + tzOffsetSeconds;
        };

        // Get first and last timestamps from fixes
        const firstFixTime = new Date(igcData.fixes[0].timestamp).getTime();
        const lastFixTime = new Date(igcData.fixes[igcData.fixes.length - 1].timestamp).getTime();
        const totalElapsedTime = (lastFixTime - firstFixTime) / 1000; // in seconds

        // Flight date as FIT timestamp
        const flightDate = new Date(igcData.date);
        const flightTimestamp = toFitTimestamp(flightDate.getTime());

        // Add a file ID message
        const fileIdMesg = {
            type: "activity",
            manufacturer: "development",
            product: 0,
            timeCreated: toFitTimestamp(firstFixTime),
            serialNumber: 1234,
        };
        encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

        // Add an activity message
        const activityMesg = {
            timestamp: toFitTimestamp(lastFixTime),
            totalTimerTime: totalElapsedTime,
            numSessions: 1,
        };
        encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

        // Add a session message
        const sessionMesg = {
            messageIndex: 0,
            timestamp: toFitTimestamp(lastFixTime),
            startTime: toFitTimestamp(firstFixTime),
            totalElapsedTime: totalElapsedTime,
            totalTimerTime: totalElapsedTime,
            sport: "flying",
            subSport: "flyParaglide",
            totalDistance: igcData.fixes[igcData.fixes.length - 1].distance || 0,
            firstLapIndex: 0,
            numLaps: 1,
        };
        encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

        // Add a lap message
        const lapMesg = {
            timestamp: toFitTimestamp(lastFixTime),
            startTime: toFitTimestamp(firstFixTime),
            totalElapsedTime: totalElapsedTime,
            totalDistance: igcData.fixes[igcData.fixes.length - 1].distance || 0,
        };
        encoder.onMesg(Profile.MesgNum.LAP, lapMesg);

        // Add record messages for each fix
        for (const fix of igcData.fixes) {
            const fixTime = new Date(fix.timestamp).getTime();
            const recordMesg = {
                timestamp: toFitTimestamp(fixTime),
                positionLat: Math.round(fix.latitude * (Math.pow(2, 31) / 180)), // Convert to semicircles
                positionLong: Math.round(fix.longitude * (Math.pow(2, 31) / 180)), // Convert to semicircles
                altitude: fix.gpsAltitude || 0,
                speed: fix.hspeed,
                verticalSpeed: fix.vspeed,
                distance: fix.distance
            };
            encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
        }

        // Close the encoder and get the FIT file as a byte array
        const fitData = encoder.close();

        // Write the FIT file
        fs.writeFileSync(outputPath, Buffer.from(fitData));

        console.log(`FIT file successfully created at ${outputPath}`);
        return true;
    } catch (error) {
        console.error(`Error converting IGC to FIT: ${error.message}`);
        return false;
    }
}
