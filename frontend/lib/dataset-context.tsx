"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ApiError, getModelInfo, getSampleData, getSchema } from "./api";
import type {
  BatchScoreResponse,
  DatasetSummary,
  ModelResponse,
  QualityReport,
  RowError,
  SchemaResponse,
  ScoredRow,
} from "./types";

interface DatasetContextValue {
  schema: SchemaResponse | null;
  modelInfo: ModelResponse | null;
  rows: ScoredRow[];
  summary: DatasetSummary | null;
  quality: QualityReport | null;
  errors: RowError[];
  isUploaded: boolean;
  uploadedFilename: string | null;
  loading: boolean;
  wakingUp: boolean;
  error: string | null;
  isOffline: boolean;
  reload: () => Promise<void>;
  applyUploadedDataset: (data: BatchScoreResponse, filename: string) => void;
  resetToSample: () => Promise<void>;
}

const DatasetContext = createContext<DatasetContextValue | null>(null);

const UPLOAD_CACHE_KEY = "staywise-uploaded-dataset-v1";

export function DatasetProvider({ children }: { children: React.ReactNode }) {
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [modelInfo, setModelInfo] = useState<ModelResponse | null>(null);
  const [sampleCache, setSampleCache] = useState<BatchScoreResponse | null>(null);
  const [activeData, setActiveData] = useState<BatchScoreResponse | null>(null);
  const [isUploaded, setIsUploaded] = useState(false);
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wakingUp, setWakingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsOffline(false);
    setWakingUp(false);

    // If Render/free backend is sleeping, surface a friendly "Waking up the server" banner after 2.5s
    const wakeTimer = window.setTimeout(() => setWakingUp(true), 2500);

    try {
      const [schemaRes, modelRes, sampleRes] = await Promise.all([
        getSchema(),
        getModelInfo(),
        getSampleData(),
      ]);

      setSchema(schemaRes);
      setModelInfo(modelRes);
      setSampleCache(sampleRes);

      // Restore session-only uploaded CSV if present
      let restored = false;
      try {
        const raw = window.sessionStorage.getItem(UPLOAD_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { filename: string; data: BatchScoreResponse };
          if (parsed?.data?.rows && parsed?.data?.summary) {
            setActiveData(parsed.data);
            setIsUploaded(true);
            setUploadedFilename(parsed.filename);
            restored = true;
          }
        }
      } catch {
        // Ignore storage errors
      }

      if (!restored) {
        setActiveData(sampleRes);
        setIsUploaded(false);
        setUploadedFilename(null);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setIsOffline(err.isOffline);
      } else {
        setError("Something went wrong while loading StayWise data.");
        setIsOffline(true);
      }
    } finally {
      window.clearTimeout(wakeTimer);
      setWakingUp(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const wakeTimer = window.setTimeout(() => {
      if (active) setWakingUp(true);
    }, 2500);

    Promise.all([getSchema(), getModelInfo(), getSampleData()])
      .then(([schemaRes, modelRes, sampleRes]) => {
        if (!active) return;
        setSchema(schemaRes);
        setModelInfo(modelRes);
        setSampleCache(sampleRes);

        let restored = false;
        try {
          const raw = window.sessionStorage.getItem(UPLOAD_CACHE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as { filename: string; data: BatchScoreResponse };
            if (parsed?.data?.rows && parsed?.data?.summary) {
              setActiveData(parsed.data);
              setIsUploaded(true);
              setUploadedFilename(parsed.filename);
              restored = true;
            }
          }
        } catch {
          // Ignore storage errors
        }

        if (!restored) {
          setActiveData(sampleRes);
          setIsUploaded(false);
          setUploadedFilename(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError) {
          setError(err.message);
          setIsOffline(err.isOffline);
        } else {
          setError("Something went wrong while loading StayWise data.");
          setIsOffline(true);
        }
      })
      .finally(() => {
        window.clearTimeout(wakeTimer);
        if (active) {
          setWakingUp(false);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      window.clearTimeout(wakeTimer);
    };
  }, []);

  const applyUploadedDataset = useCallback((data: BatchScoreResponse, filename: string) => {
    setActiveData(data);
    setIsUploaded(true);
    setUploadedFilename(filename);
    try {
      // Only persist in browser sessionStorage if under ~3.5 MB to avoid quota issues
      const serialized = JSON.stringify({ filename, data });
      if (serialized.length < 3_500_000) {
        window.sessionStorage.setItem(UPLOAD_CACHE_KEY, serialized);
      } else {
        window.sessionStorage.removeItem(UPLOAD_CACHE_KEY);
      }
    } catch {
      // Keep active in React memory even if sessionStorage is full
    }
  }, []);

  const resetToSample = useCallback(async () => {
    try {
      window.sessionStorage.removeItem(UPLOAD_CACHE_KEY);
    } catch {
      // Ignore
    }
    setIsUploaded(false);
    setUploadedFilename(null);
    if (sampleCache) {
      setActiveData(sampleCache);
    } else {
      await loadAll();
    }
  }, [sampleCache, loadAll]);

  return (
    <DatasetContext.Provider
      value={{
        schema,
        modelInfo,
        rows: activeData?.rows ?? [],
        summary: activeData?.summary ?? null,
        quality: activeData?.quality ?? null,
        errors: activeData?.errors ?? [],
        isUploaded,
        uploadedFilename,
        loading,
        wakingUp,
        error,
        isOffline,
        reload: loadAll,
        applyUploadedDataset,
        resetToSample,
      }}
    >
      {children}
    </DatasetContext.Provider>
  );
}

export function useDataset(): DatasetContextValue {
  const ctx = useContext(DatasetContext);
  if (!ctx) {
    throw new Error("useDataset must be used inside DatasetProvider");
  }
  return ctx;
}
