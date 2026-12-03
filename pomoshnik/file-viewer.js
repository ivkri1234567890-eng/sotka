// Просмотрщик файлов для помошника
'use strict';

class FileViewer {
    constructor() {
        this.files = [];
        this.currentIndex = -1;
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.setupTabHandling();
    }

    setupEventListeners() {
        // Обработка drag-and-drop
        const dropZone = document.getElementById('fileDrop');
        const fileInput = document.getElementById('fileInput');
        const chooseBtn = dropZone.querySelector('button');

        chooseBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => this.handleFiles(e.target.files));

        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.style.borderColor = 'var(--blue)';
            dropZone.style.background = 'var(--mv)';
        });

        dropZone.addEventListener('dragleave', () => {
            dropZone.style.borderColor = 'var(--line)';
            dropZone.style.background = 'var(--bg)';
        });

        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.style.borderColor = 'var(--line)';
            dropZone.style.background = 'var(--bg)';
            this.handleFiles(e.dataTransfer.files);
        });

        // Навигация
        document.getElementById('filePrev').addEventListener('click', () => this.showFile(this.currentIndex - 1));
        document.getElementById('fileNext').addEventListener('click', () => this.showFile(this.currentIndex + 1));

        // Конвертация
        document.getElementById('convertSingle').addEventListener('click', () => this.convertToPDF(false));
        document.getElementById('convertAll').addEventListener('click', () => this.convertToPDF(true));
    }

    setupTabHandling() {
        const tab = document.getElementById('fileTab');
        const view = document.getElementById('fileView');
        
        tab.addEventListener('click', () => {
            document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-pressed', 'false'));
            document.querySelectorAll('main > section').forEach(s => s.hidden = true);
            
            tab.setAttribute('aria-pressed', 'true');
            view.hidden = false;
            
            // Сброс состояния при переключении
            this.resetView();
        });
    }

    async handleFiles(fileList) {
        for (let i = 0; i < fileList.length; i++) {
            const file = fileList[i];
            const fileData = await this.readFile(file);
            
            this.files.push({
                name: file.name,
                type: file.type,
                size: file.size,
                data: fileData,
                extension: file.name.split('.').pop().toLowerCase()
            });
        }

        this.updateFileList();
        
        if (this.files.length > 0 && this.currentIndex === -1) {
            this.showFile(0);
        }
    }

    readFile(file) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.readAsArrayBuffer(file);
        });
    }

    updateFileList() {
        const fileList = document.getElementById('fileList');
        const fileItems = document.getElementById('fileItems');
        
        fileItems.innerHTML = '';
        
        this.files.forEach((file, index) => {
            const li = document.createElement('li');
            li.className = 'ver';
            li.innerHTML = `
                <div>
                    <b>${file.name}</b>
                    <small>${this.formatFileSize(file.size)} • ${this.getFileTypeName(file.extension)}</small>
                </div>
                <div class="verbtns">
                    <button type="button" class="chip ${index === this.currentIndex ? 'ok' : 'muted'}" data-index="${index}">Просмотр</button>
                </div>
            `;
            
            li.querySelector('button').addEventListener('click', () => this.showFile(index));
            fileItems.appendChild(li);
        });
        
        fileList.style.display = this.files.length ? 'block' : 'none';
    }

    async showFile(index) {
        if (index < 0 || index >= this.files.length) return;
        
        this.currentIndex = index;
        const file = this.files[index];
        
        // Обновляем навигацию
        document.getElementById('fileNav').textContent = `${index + 1} / ${this.files.length}`;
        document.getElementById('filePrev').disabled = index === 0;
        document.getElementById('fileNext').disabled = index === this.files.length - 1;
        
        // Сбрасываем все панели
        this.hideAllPanels();
        
        // Показываем соответствующую панель
        try {
            switch (file.extension) {
                case 'dxf':
                    await this.showDXF(file);
                    break;
                case 'ifc':
                    await this.showIFC(file);
                    break;
                case 'json':
                    this.showJSON(file);
                    break;
                case 'csv':
                case 'xlsx':
                case 'xls':
                    this.showExcel(file);
                    break;
                case 'pdf':
                    await this.showPDF(file);
                    break;
                case 'svg':
                case 'jpg':
                case 'jpeg':
                case 'png':
                    this.showImage(file);
                    break;
                case 'zip':
                    await this.showZip(file);
                    break;
                case 'docx':
                    await this.showDocx(file);
                    break;
                case 'dwg':
                case 'fav':
                case 'pln':
                case 'pla':
                    this.showUnsupported(file);
                    break;
                default:
                    this.showText(file);
                    break;
            }
            
            document.getElementById('filePreviewPanel').hidden = false;
            document.getElementById('fileConvertPanel').hidden = false;
            
        } catch (error) {
            console.error('Ошибка показа файла:', error);
            this.showError('Не удалось открыть файл');
        }
        
        this.updateFileList();
    }

    // === РЕАЛИЗАЦИЯ ПРОСМОТРА ДЛЯ РАЗНЫХ ФОРМАТОВ ===

    async showDXF(file) {
        const preview = document.getElementById('filePreview');
        preview.innerHTML = '<div style="text-align:center;padding:40px;"><p>Просмотр DXF в разработке</p><small>Для 3D-просмотра DXF требуется three.js</small></div>';
    }

    async showIFC(file) {
        const preview = document.getElementById('filePreview');
        preview.innerHTML = '<div style="text-align:center;padding:40px;"><p>Просмотр IFC в разработке</p><small>Для 3D-просмотра IFC требуется Web-IFC</small></div>';
    }

    showJSON(file) {
        const preview = document.getElementById('filePreview');
        try {
            const text = new TextDecoder().decode(file.data);
            const json = JSON.parse(text);
            preview.innerHTML = `<pre style="background:var(--bg);padding:16px;border-radius:8px;overflow:auto;max-height:500px;">${JSON.stringify(json, null, 2)}</pre>`;
        } catch {
            this.showText(file);
        }
    }

    showExcel(file) {
        const preview = document.getElementById('filePreview');
        try {
            const data = new Uint8Array(file.data);
            const workbook = XLSX.read(data, { type: 'array' });
            
            let html = '<div style="overflow:auto;max-height:500px;">';
            
            workbook.SheetNames.forEach(sheetName => {
                const worksheet = workbook.Sheets[sheetName];
                html += `<h4>${sheetName}</h4>`;
                html += XLSX.utils.sheet_to_html(worksheet);
            });
            
            html += '</div>';
            preview.innerHTML = html;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);">Ошибка чтения Excel: ${error.message}</p>`;
        }
    }

    async showPDF(file) {
        const preview = document.getElementById('filePreview');
        try {
            const loadingTask = pdfjsLib.getDocument({ data: file.data });
            const pdf = await loadingTask.promise;
            
            // Показываем первую страницу
            const page = await pdf.getPage(1);
            const scale = 1.5;
            const viewport = page.getViewport({ scale });
            
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            await page.render({ canvasContext: context, viewport }).promise;
            
            preview.innerHTML = '';
            preview.appendChild(canvas);
            
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);">Ошибка чтения PDF: ${error.message}</p>`;
        }
    }

    showImage(file) {
        const preview = document.getElementById('filePreview');
        const blob = new Blob([file.data], { type: file.type });
        const url = URL.createObjectURL(blob);
        
        preview.innerHTML = `
            <div style="text-align:center;">
                <img src="${url}" style="max-width:100%; max-height:500px; border-radius:8px;" alt="${file.name}">
                <div style="margin-top:12px; color:var(--muted);">${file.name}</div>
            </div>
        `;
    }

    async showZip(file) {
        const preview = document.getElementById('filePreview');
        try {
            const zip = await JSZip.loadAsync(file.data);
            let html = '<h4>Содержимое архива:</h4><ul style="list-style:none;padding:0;">';
            
            zip.forEach((relativePath, zipEntry) => {
                if (!zipEntry.dir) {
                    html += `<li style="padding:4px 0; border-bottom:1px solid var(--line);">
                        📄 ${relativePath} <small style="color:var(--muted);">(${this.formatFileSize(zipEntry._data.uncompressedSize)})</small>
                    </li>`;
                }
            });
            
            html += '</ul>';
            preview.innerHTML = html;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);">Ошибка чтения ZIP: ${error.message}</p>`;
        }
    }

    async showDocx(file) {
        const preview = document.getElementById('filePreview');
        try {
            const arrayBuffer = file.data;
            const result = await mammoth.convertToHtml({ arrayBuffer });
            
            preview.innerHTML = `
                <div style="background:var(--panel); padding:20px; border-radius:8px;">
                    ${result.value}
                </div>
                ${result.messages.length ? `<div style="margin-top:16px; color:var(--muted);">
                    <small>Замечания: ${result.messages.map(m => m.message).join(', ')}</small>
                </div>` : ''}
            `;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);">Ошибка чтения DOCX: ${error.message}</p>`;
        }
    }

    showUnsupported(file) {
        this.hideAllPanels();
        document.getElementById('fileUnsupportedPanel').hidden = false;
    }

    showText(file) {
        const preview = document.getElementById('filePreview');
        try {
            const text = new TextDecoder().decode(file.data);
            preview.innerHTML = `<pre style="background:var(--bg);padding:16px;border-radius:8px;overflow:auto;max-height:500px;white-space:pre-wrap;">${this.escapeHtml(text)}</pre>`;
        } catch {
            preview.innerHTML = '<p style="color:var(--bad);">Не удалось прочитать файл как текст</p>';
        }
    }

    showError(message) {
        const preview = document.getElementById('filePreview');
        preview.innerHTML = `<p style="color:var(--bad);">${message}</p>`;
    }

    // === ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ ===

    hideAllPanels() {
        document.getElementById('filePreviewPanel').hidden = true;
        document.getElementById('fileConvertPanel').hidden = true;
        document.getElementById('fileUnsupportedPanel').hidden = true;
    }

    resetView() {
        this.files = [];
        this.currentIndex = -1;
        this.hideAllPanels();
        document.getElementById('fileList').style.display = 'none';
        document.getElementById('fileItems').innerHTML = '';
        document.getElementById('filePreview').innerHTML = '';
        document.getElementById('fileNav').textContent = '';
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    getFileTypeName(ext) {
        const types = {
            dxf: 'Чертеж DXF',
            ifc: '3D-модель IFC',
            json: 'Данные JSON',
            csv: 'Таблица CSV',
            xlsx: 'Таблица Excel',
            xls: 'Таблица Excel',
            pdf: 'Документ PDF',
            svg: 'Изображение SVG',
            jpg: 'Изображение',
            jpeg: 'Изображение',
            png: 'Изображение',
            zip: 'Архив ZIP',
            docx: 'Документ Word',
            dwg: 'Чертеж AutoCAD',
            fav: 'Файл FAV',
            pln: 'Проект ArchiCAD',
            pla: 'Проект ArchiCAD'
        };
        return types[ext] || 'Файл';
    }

    escapeHtml(text) {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    async convertToPDF(allFiles) {
        try {
            const { jsPDF } = window.jspdf;
            
            // Получаем настройки
            const format = document.getElementById('pdfFormat').value;
            const orientation = document.getElementById('pdfOrientation').value;
            const margin = parseInt(document.getElementById('pdfMargin').value);
            const headerText = document.getElementById('pdfHeader').value.trim();
            
            // Определяем формат страницы
            let pageFormat = 'a4';
            if (format === 'a3') pageFormat = 'a3';
            else if (format === 'letter') pageFormat = 'letter';
            
            const pdf = new jsPDF({
                orientation: orientation,
                unit: 'mm',
                format: pageFormat
            });
            
            // Добавляем колонтитул если указан
            if (headerText) {
                pdf.setFontSize(10);
                pdf.setTextColor(100);
                pdf.text(headerText, margin, 10);
            }
            
            const filesToConvert = allFiles ? this.files : [this.files[this.currentIndex]];
            
            for (let i = 0; i < filesToConvert.length; i++) {
                const file = filesToConvert[i];
                
                if (i > 0) {
                    pdf.addPage();
                }
                
                // Добавляем название файла
                pdf.setFontSize(14);
                pdf.setTextColor(0);
                pdf.text(file.name, margin, 20);
                
                // Конвертируем в зависимости от типа файла
                pdf.setFontSize(10);
                let yPosition = 30;
                
                switch (file.extension) {
                    case 'txt':
                    case 'json':
                    case 'csv':
                        const text = new TextDecoder().decode(file.data);
                        const lines = pdf.splitTextToSize(text, pdf.internal.pageSize.width - 2 * margin);
                        pdf.text(lines, margin, yPosition);
                        break;
                        
                    case 'pdf':
                        // Для PDF просто добавляем информацию
                        pdf.text(`PDF файл: ${file.name} (${this.formatFileSize(file.size)})`, margin, yPosition);
                        break;
                        
                    case 'xlsx':
                    case 'xls':
                    case 'csv':
                        try {
                            const data = new Uint8Array(file.data);
                            const workbook = XLSX.read(data, { type: 'array' });
                            
                            workbook.SheetNames.forEach((sheetName, index) => {
                                if (index > 0) {
                                    pdf.addPage();
                                    yPosition = 20;
                                }
                                
                                const worksheet = workbook.Sheets[sheetName];
                                const html = XLSX.utils.sheet_to_html(worksheet);
                                const tempDiv = document.createElement('div');
                                tempDiv.innerHTML = html;
                                
                                pdf.text(`Лист: ${sheetName}`, margin, yPosition);
                                yPosition += 10;
                                
                                // Простая таблица
                                const table = tempDiv.querySelector('table');
                                if (table) {
                                    const rows = table.querySelectorAll('tr');
                                    rows.forEach(row => {
                                        const cells = row.querySelectorAll('td, th');
                                        let line = '';
                                        cells.forEach(cell => {
                                            line += cell.textContent.trim() + ' | ';
                                        });
                                        pdf.text(line, margin, yPosition);
                                        yPosition += 6;
                                        
                                        if (yPosition > pdf.internal.pageSize.height - 20) {
                                            pdf.addPage();
                                            yPosition = 20;
                                        }
                                    });
                                }
                            });
                        } catch (error) {
                            pdf.text(`Ошибка обработки Excel: ${error.message}`, margin, yPosition);
                        }
                        break;
                        
                    case 'docx':
                        try {
                            const arrayBuffer = file.data;
                            const result = await mammoth.convertToHtml({ arrayBuffer });
                            const lines = pdf.splitTextToSize(result.value, pdf.internal.pageSize.width - 2 * margin);
                            pdf.text(lines, margin, yPosition);
                        } catch (error) {
                            pdf.text(`Ошибка обработки DOCX: ${error.message}`, margin, yPosition);
                        }
                        break;
                        
                    default:
                        pdf.text(`Файл ${file.name} (${file.extension})`, margin, yPosition);
                        pdf.text(`Размер: ${this.formatFileSize(file.size)}`, margin, yPosition + 6);
                        break;
                }
            }
            
            // Сохраняем PDF
            const fileName = allFiles ? 'файлы.pdf' : `${filesToConvert[0].name}.pdf`;
            pdf.save(fileName);
            
        } catch (error) {
            console.error('Ошибка конвертации в PDF:', error);
            alert('Ошибка при создании PDF: ' + error.message);
        }
    }
}

// Инициализация при загрузке
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new FileViewer());
} else {
    new FileViewer();
}