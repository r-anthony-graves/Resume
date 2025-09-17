document.addEventListener('DOMContentLoaded', function() {
    const container = document.getElementById('project-showcase-root');
    if (container) {
        container.innerHTML = `
            <div class="bg-white rounded-lg shadow-lg p-6 max-w-4xl mx-auto">
                <!-- Header -->
                <div class="flex items-center mb-6">
                    <svg class="w-6 h-6 mr-2" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"></path>
                    </svg>
                    <h1 class="text-2xl font-bold">Multi-Framework Projects</h1>
                </div>

                <!-- Project Buttons -->
                <div class="flex space-x-4 mb-6">
                    <button class="px-4 py-2 rounded-lg bg-blue-500 text-white">Python MVC Project</button>
                    <button class="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200">Java Spring MVC</button>
                    <button class="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200">C# MAUI Project</button>
                </div>

                <!-- Tabs -->
                <div class="border-b border-gray-200 mb-6">
                    <div class="flex space-x-8">
                        <button class="px-4 py-2 border-b-2 border-blue-500 text-blue-500">Project Structure</button>
                        <button class="px-4 py-2">Live Demo</button>
                        <button class="px-4 py-2">Console Output</button>
                    </div>
                </div>

                <!-- Content -->
                <div class="border rounded-lg p-4">
                    <h3 class="text-lg font-semibold mb-4">Python MVC Project Structure</h3>
                    <div class="space-y-2">
                        <!-- Project Structure Tree -->
                        <div class="ml-4">
                            <div class="flex items-center text-gray-700">
                                <span class="mr-2">📁</span> app
                            </div>
                            <div class="ml-4">
                                <div class="flex items-center text-gray-600">
                                    <span class="mr-2">📄</span> user_controller.py
                                </div>
                                <div class="flex items-center text-gray-600">
                                    <span class="mr-2">📄</span> product_controller.py
                                </div>
                            </div>
                        </div>
                        <div class="ml-4">
                            <div class="flex items-center text-gray-700">
                                <span class="mr-2">📄</span> requirements.txt
                            </div>
                            <div class="flex items-center text-gray-700">
                                <span class="mr-2">📄</span> main.py
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }
});