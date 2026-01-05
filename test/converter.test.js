import { convertIgcToFit } from '../converter.js';
import * as fs from 'node:fs';
import { jest } from '@jest/globals';

jest.mock('node:fs');

describe('convertIgcToFit', () => {
    const mockIgcData = {
        "timezone": "2",
        "date": "2024-01-01",
        "fixes": [
            {
                "timestamp": 1704096000000,
                "latitude": 34.0522,
                "longitude": -118.2437,
                "gpsAltitude": 200,
                "hspeed": 10,
                "vspeed": 1
            },
            {
                "timestamp": 1704096001000,
                "latitude": 34.0523,
                "longitude": -118.2438,
                "gpsAltitude": 201,
                "hspeed": 11,
                "vspeed": 1.1,
                "distance": 15
            }
        ]
    };

    it('should convert IGC to FIT and save the file', () => {
        const outputPath = 'test.fit';
        const result = convertIgcToFit(mockIgcData, outputPath);
        expect(result).toBe(true);
        expect(fs.writeFileSync).toHaveBeenCalled();
    });
});
