// ==========================================
// CHATX PASSWORD-LOCKED GEMINI API KEYS
// ==========================================
// Generate each encrypted value with lock-key.html using the SAME password.
// This client-side lock deters casual access; it cannot hide keys from someone
// inspecting a public GitHub Pages site or its runtime.

const ENCRYPTED_KEYS = [
    "l41HZHXyWrzAJCDmJKkVBUyE734BTuOpvq4WCzBkMlrCx0Hkqacy/u9cXbSVgv9ymxoGfg7NBJ/ZWYuZEw4z2z+BEEpSfmdy5/rVbvsUE9Ke6dZTzyJSxd/CSBF5RhS7xA==", // API Key 1 encrypted value
    "IFOT30OUO5ZnVIg2PPNYJC5A2S4kVkh2OVaZympFGs/a3jsY3bFx5tLayy3JoWyPb2d/1WigQ/6GuGcOUK7YCIPLSfp2douvlP/nWIJ0GMlWv1RA1vThk6b6SPXm+D6Yhg=="  // API Key 2 encrypted value
];
const unlockedKeys = [null, null];
let selectedApiKeyIndex = 0;

// Remove the API key saved by the previous per-visitor version.
try {
    localStorage.removeItem("geminiApiKey");
} catch (error) {
    console.warn("Could not clear the old API key:", error);
}

async function unlockApiKey(password, keyIndex = selectedApiKeyIndex) {
    if (![0, 1].includes(keyIndex)) throw new Error("Invalid API key selection.");
    if (unlockedKeys[keyIndex]) return unlockedKeys[keyIndex];
    const encryptedKey = ENCRYPTED_KEYS[keyIndex];
    if (!encryptedKey) throw new Error(`API Key ${keyIndex + 1} has not been configured.`);
    if (!password) throw new Error("Enter the ChatX password.");
    if (!window.crypto || !crypto.subtle) {
        throw new Error("Secure Web Crypto is unavailable. Open ChatX over HTTPS.");
    }

    let bytes;
    try {
        bytes = Uint8Array.from(atob(encryptedKey.trim()), c => c.charCodeAt(0));
    } catch {
        throw new Error("Encrypted API key has an invalid format.");
    }
    if (bytes.length < 29) throw new Error("Encrypted API key data is incomplete.");

    const material = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]
    );
    const aesKey = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: bytes.slice(0, 16), iterations: 600000, hash: "SHA-256" },
        material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
    );

    try {
        const plain = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: bytes.slice(16, 28) }, aesKey, bytes.slice(28)
        );
        const key = new TextDecoder().decode(plain).trim();
        if (!key) throw new Error("Decrypted API key is empty.");
        unlockedKeys[keyIndex] = key;
        return key;
    } catch (error) {
        if (error && error.message === "Decrypted API key is empty.") throw error;
        throw new Error("Incorrect ChatX password or damaged encrypted key.");
    }
}

// In-memory conversation history, per chat
const conversations = {};


// ==========================================
// CHATX - FRONTEND JAVASCRIPT
// Markdown + Streaming + Code Blocks
// File Upload + Voice Input
// ==========================================


// ==========================================
// CURRENT CONVERSATION
// ==========================================

let chatId = Date.now().toString();
let currentChatTitle = null;


// ==========================================
// SAVED CHATS
// ==========================================

let savedChats =
    JSON.parse(
        localStorage.getItem("chatx-chats")
    ) || [];


// ==========================================
// SELECTED FILE
// ==========================================

let selectedFile = null;


// ==========================================
// ELEMENTS
// ==========================================

const messageInput =
    document.getElementById("messageInput");

const chatArea =
    document.getElementById("chatArea");

const sendButton =
    document.getElementById("sendButton");

const historyList =
    document.getElementById("historyList");

const fileInput =
    document.getElementById("fileInput");


// ==========================================
// SEND MESSAGE
// ==========================================

async function sendMessage() {

    const message =
        messageInput.value.trim();

    // Allow sending if either message OR file exists
    if (!message && !selectedFile) {
        return;
    }


    // Create title from first message
    if (!currentChatTitle) {

        currentChatTitle =
            message ||
            selectedFile.name;

        saveCurrentChat();

        renderHistory();

    }


    // ==========================================
    // SHOW USER MESSAGE
    // ==========================================

    let displayMessage =
        message;

    if (selectedFile) {

        if (displayMessage) {

            displayMessage +=
                `\n📎 ${selectedFile.name}`;

        } else {

            displayMessage =
                `📎 ${selectedFile.name}`;

        }

    }


    addMessage(
        displayMessage,
        "user"
    );


    // Save user message
    addMessageToCurrentChat(
        displayMessage,
        "user"
    );


    // Clear input
    messageInput.value = "";


    // Reset placeholder
    messageInput.placeholder =
        "Message ChatX...";


    // Disable send button
    sendButton.disabled = true;


    // Create AI message
    const aiMessage =
        addMessage(
            "",
            "ai"
        );


    const content =
        aiMessage.querySelector(
            ".message-content"
        );


    // Start thinking animation
    startThinkingAnimation(
        content
    );


    try {

        await getAIResponse(
            message,
            content
        );

    } catch (error) {

        console.error(error);

        stopThinkingAnimation(
            content
        );

        content.textContent =
            `Sorry, something went wrong: ${error.message}`;

    }


    // Clear selected file
    selectedFile = null;

    if (fileInput) {
        fileInput.value = "";
    }


    sendButton.disabled = false;

    messageInput.focus();

}


// ==========================================
// THINKING ANIMATION
// ==========================================

let thinkingTimer = null;


function startThinkingAnimation(
    element
) {

    element.classList.add("thinking");
    element.innerHTML =
        '<span class="typing" role="status" aria-label="Thinking"><i></i><i></i><i></i></span>';

}


// ==========================================
// STOP THINKING
// ==========================================

function stopThinkingAnimation(
    element
) {

    if (thinkingTimer) {

        clearInterval(
            thinkingTimer
        );

        thinkingTimer = null;

    }


    element.classList.remove(
        "thinking"
    );

}


// ==========================================
// ATTACHMENTS
// ==========================================

const TEXT_FILE = /\.(txt|md|csv|json|js|jsx|ts|tsx|html|css|py|java|c|cpp|h|cs|php|rb|go|rs|sql|xml|yml|yaml)$/i;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 500000;

async function fileToParts(file) {
    if (file.size > MAX_FILE_BYTES) {
        throw new Error("File is larger than 10 MB");
    }

    if (/^image\/(png|jpeg|webp|heic|heif)$/.test(file.type) || file.type === "application/pdf") {
        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
        return [{ inlineData: { mimeType: file.type, data: dataUrl.split(",")[1] } }];
    }

    let text = "";

    if (/\.zip$/i.test(file.name)) {
        const { default: JSZip } = await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
        const zip = await JSZip.loadAsync(file);

        // Skip dependencies, secrets and lock files
        const entries = Object.values(zip.files).filter(entry =>
            !entry.dir &&
            TEXT_FILE.test(entry.name) &&
            !/(^|\/)(node_modules|\.git)\/|(^|\/)\.env|package-lock\.json$|secret|credential/i.test(entry.name)
        );

        for (const entry of entries) {
            text += `\n--- ${entry.name} ---\n${await entry.async("string")}`;
            if (text.length > MAX_TEXT_CHARS) break;
        }
    } else if (TEXT_FILE.test(file.name)) {
        text = await file.text();
    }

    if (!text) {
        throw new Error("Unsupported or empty file. Use an image, PDF, text/code file or ZIP.");
    }

    return [{ text: `File: ${file.name}\n${text.slice(0, MAX_TEXT_CHARS)}` }];
}


// ==========================================
// STREAM GEMINI RESPONSE
// ==========================================

async function getAIResponse(
    message,
    content
) {


    // Unlock the selected API key when it is not already in memory.
    let apiKey = unlockedKeys[selectedApiKeyIndex];
    if (!apiKey) {
        const password = prompt(`Enter the ChatX password to unlock API Key ${selectedApiKeyIndex + 1}:`);
        if (!password) throw new Error("ChatX password required. Unlock it in Settings → API KEY.");
        apiKey = await unlockApiKey(password, selectedApiKeyIndex);
    }

    const history = conversations[chatId] || (conversations[chatId] = []);
    const parts = [{ text: message || "Describe the attached file." }];
    if (selectedFile) {
        parts.push(...await fileToParts(selectedFile));
    }
    const userTurn = { role: "user", parts };

    const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:streamGenerateContent?alt=sse",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
                contents: [...history.slice(-12), userTurn],
                generationConfig: { thinkingConfig: { thinkingLevel: "minimal" } }
            })
        }
    );

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const reason = data.error?.message || `Request failed (${response.status})`;
        // Ask for the key again next time if it was rejected
        if ([401, 403].includes(response.status) || /api key/i.test(reason)) {
            unlockedKeys[selectedApiKeyIndex] = null;
        }
        throw new Error(reason);
    }


    // ==========================================
    // READ STREAM
    // ==========================================

    const reader =
        response.body.getReader();


    const decoder =
        new TextDecoder();


    let buffer = "";

    let fullResponse = "";

    let firstChunk = true;


    while (true) {

        const {
            value,
            done
        } =
            await reader.read();


        if (done) {
            break;
        }


        buffer +=
            decoder.decode(
                value,
                {
                    stream: true
                }
            );


        const events =
            buffer.split(/\r?\n\r?\n/);


        buffer =
            events.pop();


        for (const event of events) {

            if (
                !event.startsWith(
                    "data:"
                )
            ) {
                continue;
            }


            const jsonText =
                event
                    .replace(
                        "data:",
                        ""
                    )
                    .trim();


            if (!jsonText) {
                continue;
            }


            const data =
                JSON.parse(
                    jsonText
                );


            if (data.error) {
                throw new Error(data.error.message);
            }

            const text = (data.candidates?.[0]?.content?.parts || [])
                .filter(part => !part.thought)
                .map(part => part.text || "")
                .join("");

            if (!text) {
                continue;
            }


            // ==========================================
            // FIRST RESPONSE CHUNK
            // ==========================================

            if (firstChunk) {

                stopThinkingAnimation(
                    content
                );


                content.innerHTML =
                    "";


                content.classList.add(
                    "response-start"
                );


                firstChunk = false;

            }


            // ==========================================
            // ADD STREAMED TEXT
            // ==========================================

            fullResponse +=
                text;


            // ==========================================
            // MARKDOWN
            // ==========================================

            content.innerHTML =
                marked.parse(
                    fullResponse
                );


            // ==========================================
            // ADD CODE BUTTONS
            // ==========================================

            addCodeButtons(
                content
            );


            // ==========================================
            // SMOOTH SCROLLING
            // ==========================================

            chatArea.scrollTo({

                top:
                    chatArea.scrollHeight,

                behavior:
                    "smooth"

            });

        }

    }


    // ==========================================
    // SAVE COMPLETE RESPONSE
    // ==========================================

    if (!fullResponse) {
        throw new Error("Empty response from Gemini");
    }

    history.push(userTurn, { role: "model", parts: [{ text: fullResponse }] });

    if (fullResponse) {

        addMessageToCurrentChat(
            fullResponse,
            "ai"
        );

    }

}


// ==========================================
// ADD CODE BUTTONS
// ==========================================

function addCodeButtons(
    container
) {

    const codeBlocks =
        container.querySelectorAll(
            "pre"
        );


    codeBlocks.forEach(
        pre => {

            // Don't add twice
            if (
                pre.querySelector(
                    ".code-copy-btn"
                )
            ) {
                return;
            }


            const code =
                pre.querySelector(
                    "code"
                );


            if (!code) {
                return;
            }


            // Create wrapper
            const wrapper =
                document.createElement(
                    "div"
                );


            wrapper.className =
                "code-block-wrapper";


            // Create header
            const header =
                document.createElement(
                    "div"
                );


            header.className =
                "code-header";


            // Language name
            const language =
                document.createElement(
                    "span"
                );


            language.className =
                "code-language";


            const className =
                code.className || "";


            const match =
                className.match(
                    /language-([\w+-]+)/
                );


            language.textContent =
                match
                    ? match[1].toUpperCase()
                    : "CODE";


            // Copy button
            const copyButton =
                document.createElement(
                    "button"
                );


            copyButton.className =
                "code-copy-btn";


            copyButton.textContent =
                "📋 Copy Code";


            copyButton.onclick =
                async () => {

                    try {

                        await navigator.clipboard
                            .writeText(
                                code.innerText
                            );


                        copyButton.textContent =
                            "✓ Copied!";


                        setTimeout(() => {

                            copyButton.textContent =
                                "📋 Copy Code";

                        }, 1500);


                    } catch (error) {

                        console.error(
                            "Code copy failed:",
                            error
                        );

                    }

                };


            header.appendChild(
                language
            );


            header.appendChild(
                copyButton
            );


            // Move code into wrapper
            pre.parentNode.insertBefore(
                wrapper,
                pre
            );


            wrapper.appendChild(
                header
            );


            wrapper.appendChild(
                pre
            );

        }
    );

}


// ==========================================
// ADD MESSAGE
// ==========================================

function addMessage(
    text,
    sender
) {

    const welcome =
        document.querySelector(
            ".welcome"
        );


    if (welcome) {
        welcome.remove();
    }


    const messageDiv =
        document.createElement(
            "div"
        );


    messageDiv.className =
        `message ${sender}`;


    const contentDiv =
        document.createElement(
            "div"
        );


    contentDiv.className =
        "message-content";


    // ==========================================
    // AI MARKDOWN
    // ==========================================

    if (
        sender === "ai" &&
        text
    ) {

        contentDiv.innerHTML =
            marked.parse(
                text
            );


        addCodeButtons(
            contentDiv
        );

    } else {

        contentDiv.textContent =
            text;

    }


    messageDiv.appendChild(
        contentDiv
    );


    // ==========================================
    // COPY RESPONSE
    // ==========================================

    if (sender === "ai") {

        const copyButton =
            document.createElement(
                "button"
            );


        copyButton.className =
            "copy-btn";


        copyButton.textContent =
            "📋 Copy";


        copyButton.onclick =
            async () => {

                try {

                    await navigator.clipboard
                        .writeText(
                            contentDiv.innerText
                        );


                    copyButton.textContent =
                        "✓ Copied";


                    setTimeout(() => {

                        copyButton.textContent =
                            "📋 Copy";

                    }, 1500);


                } catch (error) {

                    console.error(
                        "Copy failed:",
                        error
                    );

                }

            };


        messageDiv.appendChild(
            copyButton
        );

    }


    chatArea.appendChild(
        messageDiv
    );


    chatArea.scrollTop =
        chatArea.scrollHeight;


    return messageDiv;

}


// ==========================================
// SAVE MESSAGE
// ==========================================

function addMessageToCurrentChat(
    text,
    sender
) {

    let chat =
        savedChats.find(
            chat =>
                chat.id === chatId
        );


    if (!chat) {

        chat = {

            id: chatId,

            title:
                currentChatTitle ||
                "New Chat",

            messages: []

        };


        savedChats.unshift(
            chat
        );

    }


    chat.messages.push({

        text: text,

        sender: sender

    });


    chat.title =
        currentChatTitle ||
        chat.title;


    saveChats();

}


// ==========================================
// SAVE CURRENT CHAT
// ==========================================

function saveCurrentChat() {

    let chat =
        savedChats.find(
            chat =>
                chat.id === chatId
        );


    if (!chat) {

        savedChats.unshift({

            id: chatId,

            title:
                currentChatTitle ||
                "New Chat",

            messages: []

        });

    }


    saveChats();

}


// ==========================================
// SAVE ALL CHATS
// ==========================================

function saveChats() {

    localStorage.setItem(
        "chatx-chats",
        JSON.stringify(
            savedChats
        )
    );

}


// ==========================================
// RENDER HISTORY
// ==========================================

function renderHistory() {

    if (!historyList) {
        return;
    }


    historyList.innerHTML = "";


    if (savedChats.length === 0) {

        const welcomeHistory =
            document.createElement(
                "div"
            );


        welcomeHistory.className =
            "history-item";


        welcomeHistory.innerHTML = `
            <span>💬</span>
            <span>Welcome to ChatX</span>
        `;


        historyList.appendChild(
            welcomeHistory
        );


        return;

    }


    savedChats.forEach(
        (chat) => {

            const historyItem =
                document.createElement(
                    "div"
                );


            historyItem.className =
                "history-item";


            if (chat.id === chatId) {

                historyItem.classList.add(
                    "active"
                );

            }


            const icon =
                document.createElement(
                    "span"
                );


            icon.textContent =
                "💬";


            const title =
                document.createElement(
                    "span"
                );


            title.textContent =
                chat.title.length > 28
                    ? chat.title.substring(
                        0,
                        28
                    ) + "..."
                    : chat.title;


            historyItem.appendChild(
                icon
            );


            historyItem.appendChild(
                title
            );


            // ==========================================
            // CHAT MENU BUTTON
            // ==========================================

            const menuButton =
                document.createElement(
                    "button"
                );


            menuButton.className =
                "chat-menu-btn";


            menuButton.textContent =
                "⋮";


            menuButton.title =
                "Chat options";


            menuButton.onclick =
                (event) => {

                    event.stopPropagation();

                    showChatMenu(
                        chat,
                        historyItem,
                        menuButton
                    );

                };


            historyItem.appendChild(
                menuButton
            );


            // ==========================================
            // OPEN CHAT
            // ==========================================

            historyItem.onclick =
                (event) => {

                    // Don't open chat when clicking
                    // the menu button or menu
                    if (
                        event.target.closest(
                            ".chat-options-menu"
                        ) ||
                        event.target.closest(
                            ".chat-menu-btn"
                        )
                    ) {
                        return;
                    }


                    openChat(
                        chat.id
                    );

                };


            historyList.appendChild(
                historyItem
            );

        }
    );

}


// ==========================================
// CHAT OPTIONS MENU
// ==========================================

function showChatMenu(
    chat,
    historyItem,
    menuButton
) {

    // ==========================================
    // CHECK IF THIS MENU IS ALREADY OPEN
    // ==========================================

    const existingMenu =
        historyItem.querySelector(
            ".chat-options-menu"
        );


    // If clicked again, close it
    if (existingMenu) {

        existingMenu.remove();

        return;

    }


    // ==========================================
    // CLOSE ANY OTHER OPEN MENU
    // ==========================================

    document
        .querySelectorAll(
            ".chat-options-menu"
        )
        .forEach(
            menu => menu.remove()
        );


    // ==========================================
    // CREATE MENU
    // ==========================================

    const menu =
        document.createElement(
            "div"
        );


    menu.className =
        "chat-options-menu";


    // ==========================================
    // RENAME BUTTON
    // ==========================================

    const renameButton =
        document.createElement(
            "button"
        );


    renameButton.textContent =
        "✏️ Rename";


    renameButton.onclick =
        (event) => {

            event.stopPropagation();


            const newTitle =
                prompt(
                    "Enter a new chat name:",
                    chat.title
                );


            if (
                newTitle &&
                newTitle.trim()
            ) {

                chat.title =
                    newTitle.trim();

                saveChats();

                renderHistory();

            }


            // Close menu
            menu.remove();

        };


    // ==========================================
    // DELETE BUTTON
    // ==========================================

    const deleteButton =
        document.createElement(
            "button"
        );


    deleteButton.textContent =
        "🗑️ Delete";


    deleteButton.onclick =
        (event) => {

            event.stopPropagation();


            const confirmDelete =
                confirm(
                    "Delete this chat?"
                );


            if (!confirmDelete) {

                // Keep menu open if user cancels
                return;

            }


            savedChats =
                savedChats.filter(
                    item =>
                        item.id !==
                        chat.id
                );


            localStorage.setItem(
                "chatx-chats",
                JSON.stringify(
                    savedChats
                )
            );


            if (
                chat.id === chatId
            ) {

                newChat();

            } else {

                renderHistory();

            }


            menu.remove();

        };


    // ==========================================
    // ADD BUTTONS TO MENU
    // ==========================================

    menu.appendChild(
        renameButton
    );


    menu.appendChild(
        deleteButton
    );


    // ==========================================
    // ADD MENU TO CHAT
    // ==========================================

    historyItem.appendChild(
        menu
    );

}


// ==========================================
// OPEN SAVED CHAT
// ==========================================

function openChat(
    selectedChatId
) {

    const chat =
        savedChats.find(
            chat =>
                chat.id ===
                selectedChatId
        );


    if (!chat) {
        return;
    }


    // Close any open chat menu
    document
        .querySelectorAll(
            ".chat-options-menu"
        )
        .forEach(
            menu => menu.remove()
        );


    chatId =
        chat.id;


    currentChatTitle =
        chat.title;


    chatArea.innerHTML =
        "";


    chat.messages.forEach(
        message => {

            addMessage(
                message.text,
                message.sender
            );

        }
    );


    renderHistory();

    messageInput.focus();

}


// ==========================================
// ENTER KEY
// ==========================================

function handleKey(event) {

    if (
        event.key === "Enter" &&
        !event.shiftKey
    ) {

        event.preventDefault();

        sendMessage();

    }

}


// ==========================================
// SUGGESTIONS
// ==========================================

function useSuggestion(
    text
) {

    messageInput.value =
        text;

    messageInput.focus();

    sendMessage();

}


// ==========================================
// NEW CHAT
// ==========================================

function newChat() {

    // Close any open menu
    document
        .querySelectorAll(
            ".chat-options-menu"
        )
        .forEach(
            menu => menu.remove()
        );


    chatId =
        Date.now().toString();

    currentChatTitle =
        null;


    selectedFile =
        null;


    if (fileInput) {
        fileInput.value = "";
    }


    const chatSearch =
        document.getElementById(
            "chatSearch"
        );


    if (chatSearch) {

        chatSearch.value = "";

    }


    messageInput.placeholder =
        "Message ChatX...";


    chatArea.innerHTML = `

        <div class="welcome">

            <div class="welcome-icon">
                ✦
            </div>

            <h1>
                How can I help you?
            </h1>

            <p>
                Ask ChatX anything. Let's get started.
            </p>

            <div class="suggestions">

                <button
                    onclick="useSuggestion('Explain artificial intelligence simply')"
                >
                    <span>💡</span>
                    Explain AI simply
                </button>

                <button
                    onclick="useSuggestion('Write a Python program')"
                >
                    <span>💻</span>
                    Write some code
                </button>

                <button
                    onclick="useSuggestion('Give me some creative ideas')"
                >
                    <span>✨</span>
                    Give me ideas
                </button>

            </div>

        </div>

    `;


    messageInput.value = "";

    renderHistory();

    messageInput.focus();

}


// ==========================================
// CLEAR RECENT CHATS
// ==========================================

function clearRecentChats() {

    if (savedChats.length === 0) {
        return;
    }


    const confirmDelete =
        confirm(
            "Are you sure you want to delete all recent chats?"
        );


    if (!confirmDelete) {
        return;
    }


    savedChats = [];


    localStorage.removeItem(
        "chatx-chats"
    );


    chatId =
        Date.now().toString();


    currentChatTitle =
        null;


    selectedFile =
        null;


    if (fileInput) {
        fileInput.value = "";
    }


    const chatSearch =
        document.getElementById(
            "chatSearch"
        );


    if (chatSearch) {

        chatSearch.value = "";

    }


    messageInput.placeholder =
        "Message ChatX...";


    chatArea.innerHTML = `

        <div class="welcome">

            <div class="welcome-icon">
                ✦
            </div>

            <h1>
                How can I help you?
            </h1>

            <p>
                Ask ChatX anything. Let's get started.
            </p>

            <div class="suggestions">

                <button
                    onclick="useSuggestion('Explain artificial intelligence simply')"
                >
                    <span>💡</span>
                    Explain AI simply
                </button>

                <button
                    onclick="useSuggestion('Write a Python program')"
                >
                    <span>💻</span>
                    Write some code
                </button>

                <button
                    onclick="useSuggestion('Give me some creative ideas')"
                >
                    <span>✨</span>
                    Give me ideas
                </button>

            </div>

        </div>

    `;


    messageInput.value = "";

    renderHistory();

    messageInput.focus();

}


// ==========================================
// SEARCH CHATS
// ==========================================

function searchChats() {

    const searchInput =
        document.getElementById(
            "chatSearch"
        );


    const searchText =
        searchInput.value
            .trim()
            .toLowerCase();


    const chatItems =
        document.querySelectorAll(
            "#historyList .history-item"
        );


    chatItems.forEach(
        item => {

            const text =
                item.textContent
                    .toLowerCase();


            if (
                text.includes(
                    searchText
                )
            ) {

                item.style.display =
                    "flex";

            } else {

                item.style.display =
                    "none";

            }

        }
    );

}


// ==========================================
// DARK MODE
// ==========================================

function toggleTheme() {

    document.body.classList.toggle(
        "dark-mode"
    );


    const isDark =
        document.body.classList.contains(
            "dark-mode"
        );


    localStorage.setItem(
        "chatx-dark-mode",
        isDark
    );

}


// ==========================================
// LOAD DARK MODE
// ==========================================

function loadTheme() {

    const darkMode =
        localStorage.getItem(
            "chatx-dark-mode"
        );


    if (darkMode === "true") {

        document.body.classList.add(
            "dark-mode"
        );

    }

}


// ==========================================
// MOBILE SIDEBAR
// ==========================================

function toggleSidebar() {

    const sidebar =
        document.querySelector(
            ".sidebar"
        );

    sidebar.classList.toggle(
        "open"
    );

}


// ==========================================
// SETTINGS PANEL
// ==========================================

function openSettings() {

    if (
        document.querySelector(
            ".settings-overlay"
        )
    ) {

        return;

    }


    const overlay =
        document.createElement(
            "div"
        );


    overlay.className =
        "settings-overlay";


    overlay.innerHTML = `

        <div class="settings-panel">

            <div class="settings-header">

                <h2>
                    ⚙️ Settings
                </h2>

                <button
                    class="settings-close"
                    onclick="closeSettings()"
                >
                    ✕
                </button>

            </div>


            <div class="settings-content">

                <div class="setting-item">
                    <div>
                        <strong>API KEY</strong>
                        <small>Unlock and manage the ChatX Gemini API key</small>
                    </div>
                    <button class="setting-action" onclick="openApiKeySettings()">
                        🔑 Open
                    </button>
                </div>

                <div class="setting-item">

                    <div>

                        <strong>
                            Dark Mode
                        </strong>

                        <small>
                            Change ChatX appearance
                        </small>

                    </div>

                    <button
                        class="setting-action"
                        onclick="toggleTheme(); updateSettingsTheme()"
                    >
                        🌙
                    </button>

                </div>


                <div class="setting-item">

                    <div>

                        <strong>
                            Clear Chat History
                        </strong>

                        <small>
                            Delete all saved conversations
                        </small>

                    </div>

                    <button
                        class="setting-danger"
                        onclick="clearRecentChats(); closeSettings()"
                    >
                        🗑️ Clear
                    </button>

                </div>


                <div class="setting-item">

                    <div>

                        <strong>
                            About ChatX
                        </strong>

                        <small>
                            AI assistant powered by Gemini
                        </small>

                    </div>

                    <span class="setting-info">
                        ChatX
                    </span>

                </div>

            </div>

        </div>

    `;


    document.body.appendChild(
        overlay
    );

}


// ==========================================
// CLOSE SETTINGS
// ==========================================

function closeSettings() {

    const overlay =
        document.querySelector(
            ".settings-overlay"
        );


    if (overlay) {

        overlay.remove();

    }

}


// ==========================================
// API KEY SETTINGS
// ==========================================

function openApiKeySettings() {
    const content = document.querySelector(".settings-content");
    if (!content) return;

    content.innerHTML = `
        <div class="setting-item" style="display:block;">
            <div style="margin-bottom:14px;">
                <strong>Manage Gemini API Keys</strong>
                <small style="display:block;margin-top:5px;">Select which key to unlock, view, or use for ChatX.</small>
            </div>
            <label for="chatxApiKeySelect" style="display:block;margin-bottom:7px;">Select API key</label>
            <select id="chatxApiKeySelect" onchange="selectChatXApiKey(this.value)" style="width:100%;padding:11px 12px;border-radius:10px;margin-bottom:14px;">
                <option value="0">API Key 1</option>
                <option value="1">API Key 2</option>
            </select>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input id="chatxApiPassword" type="password" placeholder="Enter ChatX password" autocomplete="current-password" style="flex:1;min-width:160px;padding:11px 12px;border-radius:10px;">
                <button class="setting-action" onclick="unlockApiKeyFromSettings()">Unlock</button>
            </div>
            <p id="chatxApiKeyStatus" role="status" aria-live="polite"></p>
            <div id="chatxApiKeyTools" style="display:none;margin-top:16px;">
                <label for="chatxApiKeyValue" style="display:block;margin-bottom:7px;">Selected Gemini API key</label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <input id="chatxApiKeyValue" type="password" readonly autocomplete="off" style="flex:1;min-width:160px;padding:11px 12px;border-radius:10px;">
                    <button id="chatxApiKeyVisibility" class="setting-action" onclick="toggleApiKeyVisibility()">Show</button>
                    <button class="setting-action" onclick="copyApiKey()">Copy</button>
                </div>
                <button class="setting-action" style="margin-top:12px;" onclick="useSelectedApiKey()">Use this API key</button>
                <button class="setting-danger" style="margin-top:12px;" onclick="lockApiKey()">Lock selected API key</button>
            </div>
        </div>
        <button class="setting-action" style="margin-top:12px;" onclick="backToSettings()">← Back to Settings</button>
    `;
    if (unlockedKeys[selectedApiKeyIndex]) showUnlockedApiKey();
}

function selectChatXApiKey(value) {
    selectedApiKeyIndex = Number(value);
    const status = document.getElementById("chatxApiKeyStatus");
    const tools = document.getElementById("chatxApiKeyTools");
    if (tools) tools.style.display = "none";
    const password = document.getElementById("chatxApiPassword");
    if (password) password.value = "";
    if (status) status.textContent = `Selected API Key ${selectedApiKeyIndex + 1}.`;
    if (unlockedKeys[selectedApiKeyIndex]) showUnlockedApiKey();
}

async function unlockApiKeyFromSettings() {
    const passwordInput = document.getElementById("chatxApiPassword");
    const status = document.getElementById("chatxApiKeyStatus");
    if (!passwordInput || !status) return;
    try {
        await unlockApiKey(passwordInput.value, selectedApiKeyIndex);
        passwordInput.value = "";
        status.textContent = `API Key ${selectedApiKeyIndex + 1} unlocked successfully.`;
        showUnlockedApiKey();
    } catch (error) { status.textContent = error.message; }
}

function showUnlockedApiKey() {
    const tools = document.getElementById("chatxApiKeyTools");
    const keyInput = document.getElementById("chatxApiKeyValue");
    const key = unlockedKeys[selectedApiKeyIndex];
    if (!tools || !keyInput || !key) return;
    tools.style.display = "block";
    keyInput.value = key;
    keyInput.type = "password";
    const button = document.getElementById("chatxApiKeyVisibility");
    if (button) button.textContent = "Show";
}

function useSelectedApiKey() {
    if (!unlockedKeys[selectedApiKeyIndex]) return;
    const status = document.getElementById("chatxApiKeyStatus");
    if (status) status.textContent = `ChatX will use API Key ${selectedApiKeyIndex + 1} for new requests.`;
}

function toggleApiKeyVisibility() {
    const keyInput = document.getElementById("chatxApiKeyValue");
    const button = document.getElementById("chatxApiKeyVisibility");
    if (!keyInput) return;
    keyInput.type = keyInput.type === "password" ? "text" : "password";
    if (button) button.textContent = keyInput.type === "password" ? "Show" : "Hide";
}

async function copyApiKey() {
    const key = unlockedKeys[selectedApiKeyIndex];
    if (!key) return;
    const status = document.getElementById("chatxApiKeyStatus");
    try {
        await navigator.clipboard.writeText(key);
        if (status) status.textContent = `API Key ${selectedApiKeyIndex + 1} copied.`;
    } catch (error) {
        if (status) status.textContent = "Copy failed. Check browser clipboard permissions.";
    }
}

function lockApiKey() {
    unlockedKeys[selectedApiKeyIndex] = null;
    const tools = document.getElementById("chatxApiKeyTools");
    const keyInput = document.getElementById("chatxApiKeyValue");
    const status = document.getElementById("chatxApiKeyStatus");
    if (keyInput) keyInput.value = "";
    if (tools) tools.style.display = "none";
    if (status) status.textContent = `API Key ${selectedApiKeyIndex + 1} locked.`;
}

function backToSettings() {
    closeSettings();
    openSettings();
}


// ==========================================
// SETTINGS THEME ANIMATION
// ==========================================

function updateSettingsTheme() {

    const panel =
        document.querySelector(
            ".settings-panel"
        );


    if (panel) {

        panel.classList.add(
            "settings-refresh"
        );


        setTimeout(() => {

            panel.classList.remove(
                "settings-refresh"
            );

        }, 200);

    }

}


// ==========================================
// FILE SELECTION
// ==========================================

if (fileInput) {

    fileInput.addEventListener(
        "change",
        function () {

            const file =
                this.files[0];


            if (!file) {
                return;
            }


            selectedFile =
                file;


            console.log(
                "Selected file:",
                file.name
            );


            messageInput.placeholder =
                `Attached: ${file.name}`;

        }
    );

}


// ==========================================
// LOAD CHAT HISTORY
// ==========================================

function loadChatHistory() {

    renderHistory();

}


// ==========================================
// START CHATX
// ==========================================

loadTheme();

loadChatHistory();


// ==========================================
// VOICE INPUT
// ==========================================

function startVoiceInput() {

    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;


    if (!SpeechRecognition) {

        alert(
            "Voice input is not supported in this browser."
        );

        return;

    }


    const recognition =
        new SpeechRecognition();


    recognition.lang =
        "en-US";


    recognition.continuous =
        false;


    recognition.interimResults =
        false;


    recognition.onstart =
        function () {

            const micButton =
                document.querySelector(
                    ".mic-btn"
                );


            if (micButton) {

                micButton.classList.add(
                    "recording"
                );


                micButton.textContent =
                    "🔴";

            }


            messageInput.placeholder =
                "Listening...";

        };


    recognition.onresult =
        function (event) {

            const transcript =
                event.results[0][0].transcript;


            messageInput.value =
                transcript;

        };


    recognition.onerror =
        function (event) {

            console.error(
                "Voice recognition error:",
                event.error
            );

        };


    recognition.onend =
        function () {

            const micButton =
                document.querySelector(
                    ".mic-btn"
                );


            if (micButton) {

                micButton.classList.remove(
                    "recording"
                );


                micButton.textContent =
                    "🎤";

            }


            messageInput.placeholder =
                selectedFile
                    ? `Attached: ${selectedFile.name}`
                    : "Message ChatX...";


            messageInput.focus();

        };


    recognition.start();

}


// ==========================================
// GLOBAL CLICK HANDLER
// ==========================================
//
// This handles BOTH:
// 1. Closing the mobile sidebar
// 2. Closing the Recent Chat options menu
//
// ==========================================

document.addEventListener(
    "click",
    function (event) {

        const sidebar =
            document.querySelector(
                ".sidebar"
            );


        const menuButton =
            document.querySelector(
                ".mobile-menu"
            );


        // ==========================================
        // MOBILE SIDEBAR
        // ==========================================

        if (
            sidebar &&
            sidebar.classList.contains("open") &&
            !sidebar.contains(event.target) &&
            (!menuButton ||
                !menuButton.contains(event.target))
        ) {

            sidebar.classList.remove(
                "open"
            );

        }


        // ==========================================
        // CHAT OPTIONS MENU
        // ==========================================

        const clickedChatMenu =
            event.target.closest(
                ".chat-options-menu"
            );


        const clickedChatMenuButton =
            event.target.closest(
                ".chat-menu-btn"
            );


        // If click is outside both the menu
        // and the three-dot button, close menus
        if (
            !clickedChatMenu &&
            !clickedChatMenuButton
        ) {

            document
                .querySelectorAll(
                    ".chat-options-menu"
                )
                .forEach(
                    menu => menu.remove()
                );

        }

    }
);

