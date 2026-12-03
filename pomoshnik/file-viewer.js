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
        console.log('FileViewer initialized');
    }

    setupEventListeners() {
        console.log('Setting up event listeners');
        
        // Обработка drag-and-drop
        const dropZone = document.getElementById('fileDrop');
        const fileInput = document.getElementById('fileInput');
        const chooseBtn = dropZone.querySelector('button');

        chooseBtn.addEventListener('click', () => {
            console.log('Choose file button clicked');
            fileInput.click();
        });

        fileInput.addEventListener('change', (e) => {
            console.log('Files selected:', e.target.files.length);
            this.handleFiles(e.target.files);
        });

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
            console.log('Files dropped:', e.dataTransfer.files.length);
            this.handleFiles(e.dataTransfer.files);
        });

        // Навигация
        document.getElementById('filePrev').addEventListener('click', () => {
            console.log('Previous file');
            this.showFile(this.currentIndex - 1);
        });

        document.getElementById('fileNext').addEventListener('click', () => {
            console.log('Next file');
            this.showFile(this.currentIndex + 1);
        });

        // Конвертация
        document.getElementById('convertSingle').addEventListener('click', () => {
            console.log('Convert single file to PDF');
            this.convertToPDF(false);
        });

        document.getElementById('convertAll').addEventListener('click', () => {
            console.log('Convert all files to PDF');
            this.convertToPDF(true);
        });
    }

    setupTabHandling() {
        const tab = document.getElementById('fileTab');
        const view = document.getElementById('fileView');
        
        tab.addEventListener('click', () => {
            console.log('File tab clicked');
            document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-pressed', 'false'));
            document.querySelectorAll('main > section').forEach(s => s.hidden = true);
            
            tab.setAttribute('aria-pressed', 'true');
            view.hidden = false;
            
            // Сброс состояния при переключении
            this.resetView();
        });
    }

    async handleFiles(fileList) {
        console.log('Handling files:', fileList.length);
        
        for (let i = 0; i < fileList.length; i++) {
            const file = fileList[i];
            console.log('Processing file:', file.name);
            
            try {
                const fileData = await this.readFile(file);
                
                this.files.push({
                    name: file.name,
                    type: file.type,
                    size: file.size,
                    data: fileData,
                    extension: file.name.split('.').pop().toLowerCase()
                });
                
                console.log('File added:', file.name);
            } catch (error) {
                console.error('Error reading file:', file.name, error);
            }
        }

        this.updateFileList();
        
        if (this.files.length > 0 && this.currentIndex === -1) {
            this.showFile(0);
        }
    }

    readFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = (e) => reject(e.target.error);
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
                    <b>${this.escapeHtml(file.name)}</b>
                    <small>${this.formatFileSize(file.size)} • ${this.getFileTypeName(file.extension)}</small>
                </div>
                <div class="verbtns">
                    <button type="button" class="chip ${index === this.currentIndex ? 'ok' : 'muted'}" data-index="${index}">Просмотр</button>
                </div>
            `;
            
            li.querySelector('button').addEventListener('click', () => {
                console.log('File item clicked:', index);
                this.showFile(index);
            });
            fileItems.appendChild(li);
        });
        
        fileList.style.display = this.files.length ? 'block' : 'none';
    }

    async showFile(index) {
        console.log('Showing file:', index);
        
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
            const preview = document.getElementById('filePreview');
            preview.innerHTML = '<div style="text-align:center;padding:40px;">Загрузка...</div>';
            
            switch (file.extension) {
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
                case 'txt':
                    this.showText(file);
                    break;
                case 'dxf':
                    await this.showDXF(file);
                    break;
                case 'ifc':
                case 'dwg':
                case 'fav':
                case 'pln':
                case 'pla':
                    this.showUnsupported(file);
                    break;
                default:
                    this.showUnsupported(file);
                    break;
            }
            
            if (document.getElementById('fileUnsupportedPanel').hidden) {
                document.getElementById('filePreviewPanel').hidden = false;
                document.getElementById('fileConvertPanel').hidden = false;
            }
            
        } catch (error) {
            console.error('Error showing file:', error);
            this.showError('Не удалось открыть файл: ' + error.message);
        }
        
        this.updateFileList();
    }

    // === РЕАЛИЗАЦИЯ ПРОСМОТРА ===

    showJSON(file) {
        const preview = document.getElementById('filePreview');
        try {
            const text = new TextDecoder().decode(file.data);
            const json = JSON.parse(text);
            preview.innerHTML = `
                <div style="background:var(--bg);padding:16px;border-radius:8px;overflow:auto;max-height:500px;">
                    <pre style="margin:0;font-family:monospace;">${this.escapeHtml(JSON.stringify(json, null, 2))}</pre>
                </div>
            `;
        } catch (error) {
            this.showText(file);
        }
    }

    async showDXF(file) {
        const preview = document.getElementById('filePreview');
        try {
            if (typeof ThreeDxf === 'undefined') {
                throw new Error('ThreeDxf library not loaded');
            }
            
            const text = new TextDecoder().decode(file.data);
            
            // Создаем контейнер для 3D просмотра
            preview.innerHTML = `
                <div style="text-align:center;padding:20px;">
                    <h4>Просмотр DXF чертежа</h4>
                    <div id="dxf-viewer" style="width:100%; height:400px; border:1px solid var(--line); border-radius:8px;"></div>
                    <div style="margin-top:16px;">
                        <button id="dxf-fit" class="chip muted" style="margin-right:8px;">Вписать в экран</button>
                        <button id="dxf-zoom-in" class="chip muted" style="margin-right:8px;">+</button>
                        <button id="dxf-zoom-out" class="chip muted">-</button>
                    </div>
                    <p style="color:var(--muted);margin-top:12px;">
                        Файл: ${this.escapeHtml(file.name)} • ${this.formatFileSize(file.size)}
                    </p>
                </div>
            `;
            
            // Инициализация ThreeDxf
            const dxfViewer = new ThreeDxf.Viewer(
                document.getElementById('dxf-viewer'),
                text,
                {
                    width: '100%',
                    height: '400px',
                    clearColor: 0xFFFFFF,
                    fontFamily: 'Arial, sans-serif'
                }
            );
            
            // Обработчики кнопок
            document.getElementById('dxf-fit').addEventListener('click', () => dxfViewer.zoomToExtents());
            document.getElementById('dxf-zoom-in').addEventListener('click', () => dxfViewer.zoomIn());
            document.getElementById('dxf-zoom-out').addEventListener('click', () => dxfViewer.zoomOut());
            
        } catch (error) {
            console.error('DXF rendering error:', error);
            preview.innerHTML = `
                <div style="text-align:center;padding:40px;">
                    <p style="color:var(--bad);">Ошибка отображения DXF: ${this.escapeHtml(error.message)}</p>
                    <p style="color:var(--muted);margin-top:12px;">
                        Файл: ${this.escapeHtml(file.name)} • ${this.formatFileSize(file.size)}
                    </p>
                </div>
            `;
        }
    }

    showExcel(file) {
        const preview = document.getElementById('filePreview');
        try {
            if (typeof XLSX === 'undefined') {
                throw new Error('SheetJS library not loaded');
            }
            
            const data = new Uint8Array(file.data);
            const workbook = XLSX.read(data, { type: 'array' });
            
            let html = '<div style="overflow:auto;max-height:500px;">';
            
            workbook.SheetNames.forEach(sheetName => {
                const worksheet = workbook.Sheets[sheetName];
                html += `<h4 style="margin:16px 0 8px 0;">${this.escapeHtml(sheetName)}</h4>`;
                html += XLSX.utils.sheet_to_html(worksheet);
            });
            
            html += '</div>';
            preview.innerHTML = html;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);padding:20px;">Ошибка чтения Excel: ${this.escapeHtml(error.message)}</p>`;
        }
    }

    async showPDF(file) {
        const preview = document.getElementById('filePreview');
        const pdf = await pdfjsLib.getDocument({data: file.data.slice(0), isEvalSupported:false}).promise;
        if (this.files[this.currentIndex] !== file) { await pdf.destroy(); return; }
        preview.replaceChildren();
        const nav = document.createElement('div'), canvas = document.createElement('canvas');
        const prev = document.createElement('button'), next = document.createElement('button'), label = document.createElement('span');
        prev.textContent = '←'; next.textContent = '→'; nav.append(prev,label,next); preview.append(nav,canvas);
        canvas.style.maxWidth = '100%'; let n=1, busy=false;
        const render = async () => {
            if(busy) return; busy=true; prev.disabled=next.disabled=true;
            try { const page=await pdf.getPage(n), viewport=page.getViewport({scale:1.5});
                canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
                await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
                label.textContent=` Страница ${n} / ${pdf.numPages} `;
            } catch(e) { label.textContent=e.message; }
            finally {busy=false; prev.disabled=n===1; next.disabled=n===pdf.numPages;}
        };
        prev.onclick=()=>{if(!busy&&n>1){n--;render();}}; next.onclick=()=>{if(!busy&&n<pdf.numPages){n++;render();}};
        await render();
    }

    showImage(file) {
        const preview = document.getElementById('filePreview');
        try {
            const blob = new Blob([file.data], { type: ({svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'})[file.extension] });
            const url = URL.createObjectURL(blob);
            
            preview.innerHTML = `
                <div style="text-align:center;">
                    <img src="${url}" style="max-width:100%; max-height:500px; border-radius:8px;" alt="${this.escapeHtml(file.name)}" onload="URL.revokeObjectURL(this.src)">
                    <div style="margin-top:12px; color:var(--muted);">${this.escapeHtml(file.name)}</div>
                </div>
            `;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);padding:20px;">Ошибка отображения изображения: ${this.escapeHtml(error.message)}</p>`;
        }
    }

    async zipEntries(file) {
        const zip=await JSZip.loadAsync(file.data);
        const entries=Object.values(zip.files).filter(e=>!e.dir);
        if(entries.length>200) throw new Error('В архиве более 200 файлов');
        let total=0;
        for(const e of entries){const size=e._data?.uncompressedSize; if(!Number.isFinite(size)||size>20*1024*1024) throw new Error('Слишком большое вложение ZIP'); total+=size;}
        if(total>80*1024*1024) throw new Error('Слишком большой распакованный архив');
        return entries;
    }
    async unpackEntry(entry) {
        const data=await entry.async('arraybuffer');
        return {name:entry.name,extension:entry.name.split('.').pop().toLowerCase(),size:data.byteLength,data,type:''};
    }
    async showZip(file) {
        const preview=document.getElementById('filePreview'), entries=await this.zipEntries(file);
        if(this.files[this.currentIndex]!==file) return;
        preview.replaceChildren();
        const title=document.createElement('h4');title.textContent='Содержимое архива';preview.append(title);
        for(const entry of entries){const button=document.createElement('button');button.textContent='Открыть: '+entry.name;button.style.display='block';
            button.onclick=async()=>{try{button.disabled=true;const item=await this.unpackEntry(entry);this.files.push(item);await this.showFile(this.files.length-1);}catch(e){alert(e.message);}finally{button.disabled=false;}};preview.append(button);}
    }

    async showDocx(file) {
        const preview = document.getElementById('filePreview');
        try {
            if (typeof mammoth === 'undefined') {
                throw new Error('Mammoth.js library not loaded');
            }
            
            const arrayBuffer = file.data;
            const result = await mammoth.extractRawText({ arrayBuffer });
            
            preview.innerHTML = `
                <div style="background:var(--panel); padding:20px; border-radius:8px; max-height:500px; overflow:auto;">
                    <pre style="white-space:pre-wrap">${this.escapeHtml(result.value)}</pre>
                </div>
                ${result.messages.length ? `<div style="margin-top:16px; color:var(--muted);">
                    <small>Замечания: ${this.escapeHtml(result.messages.map(m => m.message).join(', '))}</small>
                </div>` : ''}
            `;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);padding:20px;">Ошибка чтения DOCX: ${this.escapeHtml(error.message)}</p>`;
        }
    }

    showText(file) {
        const preview = document.getElementById('filePreview');
        try {
            const text = new TextDecoder().decode(file.data);
            preview.innerHTML = `
                <div style="background:var(--bg);padding:16px;border-radius:8px;overflow:auto;max-height:500px;">
                    <pre style="margin:0;white-space:pre-wrap;font-family:monospace;">${this.escapeHtml(text)}</pre>
                </div>
            `;
        } catch (error) {
            preview.innerHTML = `<p style="color:var(--bad);padding:20px;">Не удалось прочитать файл как текст: ${this.escapeHtml(error.message)}</p>`;
        }
    }

    showUnsupported(file) {
        this.hideAllPanels();
        document.getElementById('fileUnsupportedPanel').hidden = false;
    }

    showError(message) {
        const preview = document.getElementById('filePreview');
        preview.innerHTML = `<p style="color:var(--bad);padding:20px;">${this.escapeHtml(message)}</p>`;
    }

    // === КОНВЕРТАЦИЯ В PDF ===

    async convertToPDF(allFiles) {
        if(this.exporting) return;
        this.exporting=true;
        try {
            const {jsPDF}=window.jspdf;
            const format=document.getElementById('pdfFormat').value;
            const orientation=document.getElementById('pdfOrientation').value;
            const margin=Math.max(0,Math.min(50,Number(document.getElementById('pdfMargin').value)||0));
            const header=document.getElementById('pdfHeader').value.trim();
            const pdf=new jsPDF({orientation,format,unit:'mm'});
            const w=pdf.internal.pageSize.getWidth(),h=pdf.internal.pageSize.getHeight();
            const width=w-2*margin, height=h-2*margin;
            let pages=0; const warnings=[];
            const page=()=>{if(pages++)pdf.addPage();};
            // Canvas uses the browser's Cyrillic-capable system fonts, no remote font download.
            const textPages=(name,text)=>{
                const scale=4, c=document.createElement('canvas');c.width=Math.floor(width*scale);c.height=Math.floor(height*scale);
                const ctx=c.getContext('2d');const lineHeight=20;let y;
                const start=()=>{ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#111';ctx.font='16px Arial, sans-serif';y=20;};
                const flush=()=>{page();pdf.addImage(c.toDataURL('image/png'),'PNG',margin,margin,width,height);};
                const line=(str)=>{if(y>c.height-10){flush();start();}ctx.fillText(str,0,y);y+=lineHeight;};
                const wrap=(str)=>{let part='';for(const ch of str){if(part&&ctx.measureText(part+ch).width>c.width-4){line(part);part='';}part+=ch;}line(part);};
                start();if(header)wrap(header);wrap(name);line('');for(const row of String(text).split(/\r?\n/))wrap(row);flush();
            };
            const imagePage=(canvas)=>{page();const ratio=Math.min(width/canvas.width,height/canvas.height);pdf.addImage(canvas.toDataURL('image/png'),'PNG',margin,margin,canvas.width*ratio,canvas.height*ratio);};
            const convert=async(file,depth=0)=>{
                switch(file.extension){
                    case 'zip': if(depth>=2)throw new Error('Глубина вложенных ZIP превышена');for(const e of await this.zipEntries(file)){const item=await this.unpackEntry(e);await safe(item,depth+1);}break;
                    case 'txt':case 'csv':case 'json': textPages(file.name,new TextDecoder().decode(file.data));break;
                    case 'docx': {const result=await mammoth.extractRawText({arrayBuffer:file.data});textPages(file.name,result.value);break;}
                    case 'xlsx':case 'xls': {const book=XLSX.read(new Uint8Array(file.data),{type:'array'});for(const name of book.SheetNames)textPages(file.name+' — '+name,XLSX.utils.sheet_to_csv(book.Sheets[name]));break;}
                    case 'pdf': {const source=await pdfjsLib.getDocument({data:file.data.slice(0),isEvalSupported:false}).promise;try{for(let i=1;i<=source.numPages;i++){const p=await source.getPage(i),v=p.getViewport({scale:1.5}),c=document.createElement('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise;imagePage(c);}}finally{await source.destroy();}break;}
                    case 'svg':case 'png':case 'jpg':case 'jpeg': {const mime={svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'}[file.extension];const url=URL.createObjectURL(new Blob([file.data],{type:mime}));try{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');const ratio=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);imagePage(c);}finally{URL.revokeObjectURL(url);}break;}
                    default:throw new Error('Формат не поддерживает экспорт');
                }
            };
            const safe=async(f,d=0)=>{try{await convert(f,d);}catch(e){warnings.push(f.name+': '+e.message);}};
            const files=allFiles?[...this.files]:[this.files[this.currentIndex]].filter(Boolean);
            for(const f of files)await safe(f);
            if(!pages)throw new Error(warnings.join('\n')||'Нет файлов для экспорта');
            if(warnings.length)textPages('Пропущенные файлы',warnings.join('\n'));
            pdf.save(allFiles?'файлы.pdf':files[0].name.replace(/\.[^.]+$/,'')+'-export.pdf');
            if(warnings.length)alert('Некоторые файлы пропущены: '+warnings.length+'. См. последнюю страницу PDF.');
        }catch(e){alert('Ошибка при создании PDF: '+e.message);}finally{this.exporting=false;}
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
            txt: 'Текстовый файл',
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
}

// Инициализация при загрузке
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        console.log('DOM loaded, initializing FileViewer');
        new FileViewer();
    });
} else {
    console.log('DOM already ready, initializing FileViewer');
    new FileViewer();
}