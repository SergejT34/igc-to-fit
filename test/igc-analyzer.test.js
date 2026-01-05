import IGCAnalyzer from '../utils/igc-analyzer.js';

describe('IGCAnalyzer', () => {
    it('should have a compute method', () => {
        const analyzer = new IGCAnalyzer();
        expect(typeof analyzer.compute).toBe('function');
    });
});
