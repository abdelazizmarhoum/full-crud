import { memoryAdapter } from '@full-crud/core';
import { runAdapterComplianceSuite, type ComplianceRecord } from '../src/index.js';

runAdapterComplianceSuite('MemoryAdapter', {
  setup: () => {
    const adapter = memoryAdapter<ComplianceRecord>();
    return {
      adapter,
      reset: () => adapter.clear(),
    };
  },
});
