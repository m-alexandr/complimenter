const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join, resolve } = require('path');

module.exports = {
  output: {
    path: join(__dirname, 'dist'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  resolve: {
    alias: {
      '@org/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@org/db': resolve(__dirname, '../../packages/db/src/index.ts'),
    },
    extensionAlias: { '.js': ['.ts', '.js'] },
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      sourceMap: true,
      externalDependencies: [
        '@nestjs/common',
        '@nestjs/core',
        '@nestjs/platform-express',
        '@nestjs/config',
        '@nestjs/jwt',
        // Prisma keeps a native query compiler + schema outside the bundle,
        // and pg-boss needs its own runtime, so they stay CommonJS externals.
        '@prisma/client',
        '@prisma/adapter-pg',
        'pg',
        'pg-boss',
        // Optional integrations: only imported when their env keys exist.
        'resend',
        'dotenv',
        'openai',
        '@google/generative-ai',
      ],
    }),
  ],
};
