import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

describe('CLI executable', () => {
  it('should show help when run with -h', async () => {
    const { stdout } = await execAsync('node index.js -h');
    expect(stdout).toContain('Usage: index [options]');
    expect(stdout).toContain('CLI for converting igc file to fit');
  });
});
