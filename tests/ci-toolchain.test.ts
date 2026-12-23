import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

describe('disposable CI toolchain installation', () => {
  it('scopes Lambda alias management to the exact unqualified function', () => {
    const pipeline = readFileSync(
      'infra/environments/delivery/pipeline.tf',
      'utf8',
    );
    expect(pipeline).toMatch(
      /Action\s*=\s*\["lambda:GetAlias",\s*"lambda:UpdateAlias"\],\s*Resource\s*=\s*concat\(\[aws_lambda_function\.api\.arn\],\s*var.enable_workspace\s*\?\s*\[local.worker_arn\]\s*:\s*\[\]\)/,
    );
  });

  it('installs build tools locally without overwriting the image Node executable', () => {
    const installer = readFileSync('tools/ci-install.sh', 'utf8');
    const buildspec = readFileSync('buildspec.yml', 'utf8');
    expect(installer).toContain('${CODEBUILD_SRC_DIR:?');
    expect(installer).toContain(
      '--prefix "$CODEBUILD_SRC_DIR/.local/toolchain"',
    );
    expect(installer).toContain('node@24.20.0 pnpm@10.34.5');
    expect(installer).not.toContain('npm install --global');
    expect(buildspec).toContain(
      '$CODEBUILD_SRC_DIR/.local/toolchain/node_modules/.bin:',
    );
  });

  it('uses the same isolated Node path in the Terraform-managed deployment job', () => {
    const pipeline = readFileSync(
      'infra/environments/delivery/pipeline.tf',
      'utf8',
    );
    expect(pipeline).toContain(
      'npm install --prefix .local/toolchain --no-save --package-lock=false node@24.20.0',
    );
    expect(pipeline).toContain(
      '$CODEBUILD_SRC_DIR/.local/toolchain/node_modules/.bin:$PATH',
    );
    expect(pipeline).not.toContain('npm install --global');
  });
});

describe('The Mill dev-only release contract', () => {
  it('checks both long-lived branches but never gives GitHub Actions deployment authority', () => {
    const workflow = parse(
      readFileSync('.github/workflows/verify.yml', 'utf8'),
    );
    expect(workflow.on.pull_request.branches).toEqual(['dev', 'main']);
    expect(workflow.on.push.branches).toEqual(['dev', 'main']);
    expect(workflow.on.pull_request_target).toBeUndefined();
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(workflow.jobs)).toEqual(['verify']);
    expect(workflow.jobs.verify['runs-on']).toContain(
      'codebuild-quartermaster-dev-checks-',
    );
    const steps = workflow.jobs.verify.steps;
    expect(steps[0].with['persist-credentials']).toBe(false);
    expect(steps.map((step: { run?: string }) => step.run)).toEqual(
      expect.arrayContaining([
        'pnpm verify',
        'pnpm infra:check',
        'pnpm audit --audit-level high',
      ]),
    );
  });

  it('independently verifies the dev release and browser suite before packaging', () => {
    const spec = parse(readFileSync('buildspec.yml', 'utf8'));
    const commands: string[] = spec.phases.build.commands;
    const packageIndex = commands.indexOf('node tools/package-release.mjs');
    expect(packageIndex).toBeGreaterThan(0);
    for (const check of [
      'pnpm verify',
      'pnpm infra:check',
      'pnpm audit --audit-level high',
      'pnpm test:e2e',
    ]) {
      expect(commands.indexOf(check)).toBeGreaterThanOrEqual(0);
      expect(commands.indexOf(check)).toBeLessThan(packageIndex);
    }
  });
});
