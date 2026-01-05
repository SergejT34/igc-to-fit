#!/usr/bin/env node

import { program } from 'commander';
import figlet from 'figlet';
import IGCParser from 'igc-parser';
import * as fs from 'node:fs';
import path from 'node:path';
import { scoringRules, solver } from 'igc-xc-score';
import { convertIgcToFit } from './converter.js';

console.log(figlet.textSync("IGC 2 FIT"));

program
    .version(process.env.npm_package_version || '1.0.0')
    .description("CLI for converting igc file to fit")
    .option("-s, --src <value>", "Source *.igc file")
    .option("-d, --dst <value>", "Destination *.fit file")
    .parse(process.argv);

if (!process.argv.slice(2).length) {
    program.help();
}

function main() {
    const options = program.opts();

    if (!options.src || !options.dst) {
        console.error('Error: Both source (--src) and destination (--dst) are required');
        program.help();
        process.exit(1);
    }

    if (!fs.existsSync(options.src)) {
        console.error(`Error: Source file ${options.src} does not exist`);
        process.exit(1);
    }

    if (!options.src.toLowerCase().endsWith('.igc')) {
        console.warn('Warning: Source file does not have .igc extension. Make sure it is a valid IGC file.');
    }

    const dstDir = path.dirname(options.dst);
    if (!fs.existsSync(dstDir)) {
        console.log(`Creating output directory: ${dstDir}`);
        fs.mkdirSync(dstDir, { recursive: true });
    }

    try {
        const rule = scoringRules['XContest'];
        const igcContent = fs.readFileSync(options.src, 'utf8');
        const igcData = IGCParser.parse(igcContent, { lenient: true });

        const solverObj = solver(igcData, rule, {
            noflight: true,
            invalid: true,
            hp: true,
            trim: false,
            detectLaunch: true,
            detectLanding: true
        });

        const result = solverObj.next().value;
        if (!result.optimal) {
            console.error(`Failed to convert ${options.src} to ${options.dst}`);
            process.exit(1);
        }

        if (igcData.timezone) {
            result.opt.flight.timezone = igcData.timezone;
            console.log(`Found timezone in IGC file: UTC${igcData.timezone >= 0 ? '+' : ''}${igcData.timezone}`);
        }

        if (convertIgcToFit(result.opt.flight, options.dst)) {
            console.log(`Successfully converted ${options.src} to ${options.dst}`);
        } else {
            console.error(`Failed to convert ${options.src} to ${options.dst}`);
            process.exit(1);
        }
    } catch (error) {
        console.error(`Error during conversion process: ${error.message}`);
        process.exit(1);
    }
}

main();
