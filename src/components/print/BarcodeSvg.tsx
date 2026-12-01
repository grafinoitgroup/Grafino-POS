import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { isValidEan13 } from '../../utils/posEngine';

export type ResolvedBarcodeFormat = 'EAN13' | 'CODE128';

export function resolveBarcodeFormat(value: string): ResolvedBarcodeFormat {
  return isValidEan13(value) ? 'EAN13' : 'CODE128';
}

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  showText?: boolean;
  fontSize?: number;
  margin?: number;
  format?: 'AUTO' | 'EAN13' | 'CODE128';
  className?: string;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  height = 42,
  width = 1.6,
  showText = true,
  fontSize = 11,
  margin = 6,
  format = 'AUTO',
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cleanValue = (value || '').trim() || '200-00001';
  const targetFormat: ResolvedBarcodeFormat =
    format === 'AUTO'
      ? resolveBarcodeFormat(cleanValue)
      : format === 'EAN13' && isValidEan13(cleanValue)
        ? 'EAN13'
        : 'CODE128';

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const baseOptions = {
      lineColor: '#000000',
      background: '#FFFFFF',
      height,
      width,
      displayValue: showText,
      font: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace',
      fontSize,
      textMargin: 3,
      margin,
    };

    try {
      JsBarcode(svg, cleanValue, {
        ...baseOptions,
        format: targetFormat,
        flat: false,
      });
    } catch {
      // Safe fallback to CODE128 if value contains non-EAN characters or invalid length
      try {
        const safeCode128 = cleanValue.replace(/[^\x20-\x7E]/g, '') || '000000';
        JsBarcode(svg, safeCode128, {
          ...baseOptions,
          format: 'CODE128',
        });
      } catch {
        // Leave SVG empty only if JsBarcode fails completely
        svg.innerHTML = '';
      }
    }
  }, [cleanValue, targetFormat, height, width, showText, fontSize, margin]);

  return (
    <div
      className={`inline-flex flex-col items-center bg-white ${className}`}
      data-barcode-format={targetFormat}
      data-barcode-value={cleanValue}
    >
      <svg
        ref={svgRef}
        role="img"
        aria-label={`${targetFormat} Barcode ${cleanValue}`}
        className="max-w-full h-auto block bg-white"
      />
    </div>
  );
};
