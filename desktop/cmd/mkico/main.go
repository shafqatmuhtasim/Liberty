// Command mkico builds a Windows amd64 COFF resource object (.syso) containing an
// application icon (RT_ICON + RT_GROUP_ICON) and DPI-aware manifest (RT_MANIFEST)
// from a standard .ico file. Pure Go, zero external dependencies.
package main

import (
	"bytes"
	"encoding/binary"
	"flag"
	"fmt"
	"os"
)

const manifestXML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="Liberty.Desktop" type="win32"/>
  <description>Liberty Personal OS</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2, PerMonitor</dpiAwareness>
    </windowsSettings>
  </application>
</assembly>
`

type icoFrame struct {
	width, height, colorCount, reserved byte
	planes, bitCount                    uint16
	data                                []byte
}

func parseICO(raw []byte) ([]icoFrame, error) {
	if len(raw) < 6 {
		return nil, fmt.Errorf("ico too short")
	}
	reserved := binary.LittleEndian.Uint16(raw[0:2])
	typ := binary.LittleEndian.Uint16(raw[2:4])
	count := int(binary.LittleEndian.Uint16(raw[4:6]))
	if reserved != 0 || typ != 1 || count <= 0 {
		return nil, fmt.Errorf("invalid ico header: reserved=%d type=%d count=%d", reserved, typ, count)
	}
	if len(raw) < 6+count*16 {
		return nil, fmt.Errorf("ico directory truncated")
	}
	frames := make([]icoFrame, 0, count)
	for i := 0; i < count; i++ {
		off := 6 + i*16
		size := int(binary.LittleEndian.Uint32(raw[off+8 : off+12]))
		imgOff := int(binary.LittleEndian.Uint32(raw[off+12 : off+16]))
		if imgOff < 0 || size <= 0 || imgOff+size > len(raw) {
			return nil, fmt.Errorf("ico frame %d out of bounds", i)
		}
		frames = append(frames, icoFrame{
			width:      raw[off+0],
			height:     raw[off+1],
			colorCount: raw[off+2],
			reserved:   raw[off+3],
			planes:     binary.LittleEndian.Uint16(raw[off+4 : off+6]),
			bitCount:   binary.LittleEndian.Uint16(raw[off+6 : off+8]),
			data:       raw[imgOff : imgOff+size],
		})
	}
	return frames, nil
}

func buildGroupIcon(frames []icoFrame) []byte {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(frames)))
	for i, f := range frames {
		buf.WriteByte(f.width)
		buf.WriteByte(f.height)
		buf.WriteByte(f.colorCount)
		buf.WriteByte(f.reserved)
		_ = binary.Write(&buf, binary.LittleEndian, f.planes)
		_ = binary.Write(&buf, binary.LittleEndian, f.bitCount)
		_ = binary.Write(&buf, binary.LittleEndian, uint32(len(f.data)))
		_ = binary.Write(&buf, binary.LittleEndian, uint16(i+1))
	}
	return buf.Bytes()
}

type resLeaf struct {
	id   uint32
	lang uint32
	data []byte
}

type resType struct {
	id     uint32
	leaves []resLeaf
}

func pad4(buf *bytes.Buffer) {
	for buf.Len()%4 != 0 {
		buf.WriteByte(0)
	}
}

func writeDirHeader(buf *bytes.Buffer, idEntries uint16) {
	_ = binary.Write(buf, binary.LittleEndian, uint32(0)) // Characteristics
	_ = binary.Write(buf, binary.LittleEndian, uint32(0)) // TimeDateStamp
	_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // MajorVersion
	_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // MinorVersion
	_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // NumberOfNamedEntries
	_ = binary.Write(buf, binary.LittleEndian, idEntries) // NumberOfIdEntries
}

func buildRsrcSection(types []resType) (rsrc []byte, relocOffsets []uint32) {
	// Pre-compute exact layout offsets:
	// 1. Root directory (16 + 8*len(types))
	// 2. For each type: Name/ID directory (16 + 8*len(leaves))
	// 3. For each leaf: Language directory (16 + 8*1)
	// 4. For each leaf: IMAGE_RESOURCE_DATA_ENTRY (16 bytes)
	// 5. Raw data blobs (4-byte aligned)
	totalLeaves := 0
	for _, t := range types {
		totalLeaves += len(t.leaves)
	}

	rootSize := 16 + 8*len(types)
	typeDirOffsets := make([]uint32, len(types))
	cursor := uint32(rootSize)
	for i, t := range types {
		typeDirOffsets[i] = cursor
		cursor += uint32(16 + 8*len(t.leaves))
	}

	langDirOffsets := make([]uint32, totalLeaves)
	for i := 0; i < totalLeaves; i++ {
		langDirOffsets[i] = cursor
		cursor += 16 + 8
	}

	dataEntryOffsets := make([]uint32, totalLeaves)
	for i := 0; i < totalLeaves; i++ {
		dataEntryOffsets[i] = cursor
		cursor += 16
	}

	blobOffsets := make([]uint32, totalLeaves)
	leafIdx := 0
	for _, t := range types {
		for _, l := range t.leaves {
			for cursor%4 != 0 {
				cursor++
			}
			blobOffsets[leafIdx] = cursor
			cursor += uint32(len(l.data))
			leafIdx++
		}
	}

	var buf bytes.Buffer
	// 1. Root dir
	writeDirHeader(&buf, uint16(len(types)))
	for i, t := range types {
		_ = binary.Write(&buf, binary.LittleEndian, t.id)
		_ = binary.Write(&buf, binary.LittleEndian, uint32(0x80000000)|typeDirOffsets[i])
	}

	// 2. Type dirs
	leafIdx = 0
	for _, t := range types {
		writeDirHeader(&buf, uint16(len(t.leaves)))
		for _, l := range t.leaves {
			_ = binary.Write(&buf, binary.LittleEndian, l.id)
			_ = binary.Write(&buf, binary.LittleEndian, uint32(0x80000000)|langDirOffsets[leafIdx])
			leafIdx++
		}
	}

	// 3. Language dirs
	leafIdx = 0
	for _, t := range types {
		for _, l := range t.leaves {
			writeDirHeader(&buf, 1)
			_ = binary.Write(&buf, binary.LittleEndian, l.lang)
			_ = binary.Write(&buf, binary.LittleEndian, dataEntryOffsets[leafIdx])
			leafIdx++
		}
	}

	// 4. Data entries
	leafIdx = 0
	for _, t := range types {
		for _, l := range t.leaves {
			relocOffsets = append(relocOffsets, uint32(buf.Len()))
			_ = binary.Write(&buf, binary.LittleEndian, blobOffsets[leafIdx]) // OffsetToData (RVA via ADDR32NB reloc)
			_ = binary.Write(&buf, binary.LittleEndian, uint32(len(l.data)))  // Size
			_ = binary.Write(&buf, binary.LittleEndian, uint32(0))            // CodePage
			_ = binary.Write(&buf, binary.LittleEndian, uint32(0))            // Reserved
			leafIdx++
		}
	}

	// 5. Data blobs
	for _, t := range types {
		for _, l := range t.leaves {
			pad4(&buf)
			buf.Write(l.data)
		}
	}
	pad4(&buf)

	return buf.Bytes(), relocOffsets
}

func buildCOFF(rsrc []byte, relocOffsets []uint32) []byte {
	const (
		coffHeaderSize    = 20
		sectionHeaderSize = 40
		relocSize         = 10
		machineAMD64      = 0x8664
		relAMD64Addr32NB  = 0x0003
		scnInitDataRead   = 0x40000040
	)

	ptrToRawData := uint32(coffHeaderSize + sectionHeaderSize)
	ptrToRelocs := ptrToRawData + uint32(len(rsrc))
	ptrToSymbols := ptrToRelocs + uint32(len(relocOffsets))*relocSize

	var buf bytes.Buffer
	// COFF File Header (20 bytes)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(machineAMD64))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1)) // NumberOfSections
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // TimeDateStamp
	_ = binary.Write(&buf, binary.LittleEndian, ptrToSymbols)
	_ = binary.Write(&buf, binary.LittleEndian, uint32(1)) // NumberOfSymbols
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // SizeOfOptionalHeader
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // Characteristics

	// Section Header: .rsrc (40 bytes)
	name := [8]byte{'.', 'r', 's', 'r', 'c', 0, 0, 0}
	buf.Write(name[:])
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // VirtualSize
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // VirtualAddress
	_ = binary.Write(&buf, binary.LittleEndian, uint32(len(rsrc)))
	_ = binary.Write(&buf, binary.LittleEndian, ptrToRawData)
	_ = binary.Write(&buf, binary.LittleEndian, ptrToRelocs)
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // PointerToLinenumbers
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(relocOffsets)))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // NumberOfLinenumbers
	_ = binary.Write(&buf, binary.LittleEndian, uint32(scnInitDataRead))

	// Section raw data
	buf.Write(rsrc)

	// Relocations (10 bytes each)
	for _, off := range relocOffsets {
		_ = binary.Write(&buf, binary.LittleEndian, off)
		_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // Symbol index 0 (.rsrc)
		_ = binary.Write(&buf, binary.LittleEndian, uint16(relAMD64Addr32NB))
	}

	// Symbol table (18 bytes)
	buf.Write(name[:])
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0)) // Value
	_ = binary.Write(&buf, binary.LittleEndian, int16(1))  // SectionNumber (1-based)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // Type
	buf.WriteByte(3)                                       // IMAGE_SYM_CLASS_STATIC
	buf.WriteByte(0)                                       // NumberOfAuxSymbols

	// String table (empty, size = 4)
	_ = binary.Write(&buf, binary.LittleEndian, uint32(4))

	return buf.Bytes()
}

func main() {
	inPath := flag.String("ico", "", "path to input .ico file")
	outPath := flag.String("out", "", "path to output .syso file")
	flag.Parse()
	if *inPath == "" || *outPath == "" {
		fmt.Fprintln(os.Stderr, "usage: mkico -ico <liberty.ico> -out <resource_windows_amd64.syso>")
		os.Exit(2)
	}
	raw, err := os.ReadFile(*inPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "mkico: read ico: %v\n", err)
		os.Exit(1)
	}
	frames, err := parseICO(raw)
	if err != nil {
		fmt.Fprintf(os.Stderr, "mkico: parse ico: %v\n", err)
		os.Exit(1)
	}
	iconLeaves := make([]resLeaf, 0, len(frames))
	for i, f := range frames {
		iconLeaves = append(iconLeaves, resLeaf{id: uint32(i + 1), lang: 0x0409, data: f.data})
	}
	groupData := buildGroupIcon(frames)

	types := []resType{
		{id: 3, leaves: iconLeaves},                                                            // RT_ICON
		{id: 14, leaves: []resLeaf{{id: 1, lang: 0x0409, data: groupData}}},                    // RT_GROUP_ICON
		{id: 24, leaves: []resLeaf{{id: 1, lang: 0x0409, data: []byte(manifestXML)}}},          // RT_MANIFEST
	}
	rsrc, relocs := buildRsrcSection(types)
	coff := buildCOFF(rsrc, relocs)
	if err := os.WriteFile(*outPath, coff, 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "mkico: write syso: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("mkico: wrote %s (%d bytes, %d icon frames + manifest)\n", *outPath, len(coff), len(frames))
}
