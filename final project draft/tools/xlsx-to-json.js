const fs = require('fs');
const zlib = require('zlib');

function readZip(buffer) {
  const files = {};

  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) {
    end--;
  }
  const count = buffer.readUInt16LE(end + 10);
  let pointer = buffer.readUInt32LE(end + 16);

  for (let i = 0; i < count; i++) {
    const method = buffer.readUInt16LE(pointer + 10);
    const compressedSize = buffer.readUInt32LE(pointer + 20);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const name = buffer.toString('utf8', pointer + 46, pointer + 46 + nameLength);

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);

    files[name] = method === 8 ? zlib.inflateRawSync(raw).toString('utf8') : raw.toString('utf8');
    pointer += 46 + nameLength + extraLength + commentLength;
  }

  return files;
}

function decodeXml(text) {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (match, code) => String.fromCharCode(Number(code)))
    .replaceAll('&amp;', '&');
}

function readSharedStrings(xml) {
  if (!xml) {
    return [];
  }
  const strings = [];
  const items = xml.match(/<si>[\s\S]*?<\/si>/g) || [];
  items.forEach((item) => {
    const pieces = item.match(/<t[^>]*>[\s\S]*?<\/t>/g) || [];
    const text = pieces.map((piece) => piece.replace(/<t[^>]*>|<\/t>/g, '')).join('');
    strings.push(decodeXml(text));
  });
  return strings;
}

function columnIndex(letters) {
  let index = 0;
  for (const letter of letters) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  return index - 1;
}

function readSheet(xml, sharedStrings) {
  const rows = [];
  const rowMatches = xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || [];

  rowMatches.forEach((rowXml) => {
    const row = [];
    const cells = rowXml.match(/<c [^>]*?(\/>|>[\s\S]*?<\/c>)/g) || [];

    cells.forEach((cellXml) => {
      const ref = cellXml.match(/r="([A-Z]+)\d+"/);
      const type = cellXml.match(/t="(\w+)"/);
      const value = cellXml.match(/<v>([\s\S]*?)<\/v>/);
      const inline = cellXml.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
      if (!ref) {
        return;
      }

      let text = '';
      if (type && type[1] === 's' && value) {
        text = sharedStrings[Number(value[1])];
      } else if (inline) {
        text = decodeXml(inline[1]);
      } else if (value) {
        text = decodeXml(value[1]);
      }
      row[columnIndex(ref[1])] = text;
    });

    rows.push(row);
  });

  return rows;
}

function excelDate(serial) {
  const number = Number(serial);
  if (Number.isNaN(number) || number < 20000) {
    return serial;
  }
  const date = new Date(Math.round((number - 25569) * 86400 * 1000));
  return date.toISOString();
}

const inputPath = process.argv[2] || 'data/responses.xlsx';
const outputPath = process.argv[3] || 'data/responses.json';

const files = readZip(fs.readFileSync(inputPath));
const sharedStrings = readSharedStrings(files['xl/sharedStrings.xml']);
const rows = readSheet(files['xl/worksheets/sheet1.xml'], sharedStrings);

const questions = rows[0].map((question) => (question || '').trim());
const responses = rows
  .slice(1)
  .filter((row) => row.some((cell) => cell && String(cell).trim() !== ''))
  .map((row) => {
    const response = {};
    questions.forEach((question, index) => {
      let answer = row[index] === undefined ? '' : String(row[index]).trim();
      if (question.toLowerCase() === 'timestamp') {
        answer = excelDate(answer);
      }
      response[question] = answer;
    });
    return response;
  });

const byQuestion = {};
questions.forEach((question) => {
  byQuestion[question] = responses.map((response) => response[question]);
});

const output = {
  source: inputPath.split(/[\\/]/).pop(),
  questions: questions,
  responses: responses,
  byQuestion: byQuestion
};

fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));
console.log(`Wrote ${responses.length} responses with ${questions.length} questions to ${outputPath}`);
